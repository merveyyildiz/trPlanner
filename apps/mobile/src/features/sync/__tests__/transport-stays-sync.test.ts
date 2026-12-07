import type { SQLiteDatabase } from 'expo-sqlite';

import type { apiClient } from '@/api/client';
import { initializeDatabase } from '@/features/data/schema';
import { createStay, updateStay } from '@/features/stays/operations';
import { getStayById, getStaysByTripId } from '@/features/stays/repository';
import { createTransport, updateTransport } from '@/features/transport/operations';
import { getActiveTransport } from '@/features/transport/repository';
import { deleteItem, updateItem } from '@/features/itinerary/operations';
import { getItemById } from '@/features/itinerary/repository';
import { getOutboxEntries } from '@/features/trips/outbox-repository';
import { getCursor } from '@/features/trips/sync-meta-repository';
import { createTrip } from '@/features/trips/trip-operations';
import { getDaysByTripId, getMaxServerSeq } from '@/features/trips/trip-repository';
import { createTestDb } from '@/test-utils/sqlite-test-db';

import { getAllConflicts, getConflictsForEntity } from '../conflict-repository';
import { fieldLabel, getRecordTitle } from '../conflict-labels';
import { resolveConflict } from '../conflict-resolver';
import { pullChanges, pushOutbox } from '../sync-engine';

jest.mock('expo-crypto', () => ({
  randomUUID: (): string => require('node:crypto').randomUUID(),
}));

type FakeClient = { postAuth: jest.Mock; getAuth: jest.Mock };

function fakeClient(): FakeClient & typeof apiClient {
  const client = { postAuth: jest.fn(), getAuth: jest.fn(), post: jest.fn(), get: jest.fn() };
  return client as unknown as FakeClient & typeof apiClient;
}

let db: SQLiteDatabase;
let tripId: string;
let dayId: string;

beforeEach(async () => {
  db = createTestDb();
  await initializeDatabase(db);
  tripId = await createTrip(db, {
    name: 'Budapeşte',
    startDate: '2026-05-01',
    endDate: '2026-05-05',
    primaryTimezone: 'Europe/Budapest',
    destination: { name: 'Budapeşte', countryCode: 'HU', timezone: 'Europe/Budapest' },
  });
  dayId = (await getDaysByTripId(db, tripId))[0]?.id ?? '';
});

const NOW = '2026-01-01T00:00:00.000Z';

function serverItem(id: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    trip_id: tripId,
    day_id: dayId,
    kind: 'transport',
    title: 'Uçak',
    description: null,
    start_local: null,
    start_tz: null,
    end_local: null,
    end_tz: null,
    duration_minutes: null,
    location_text: null,
    cost_minor: null,
    cost_currency: null,
    booking_ref: null,
    booking_url: null,
    sort_key: 'a0',
    version: 1,
    server_seq: 7,
    created_at: NOW,
    updated_at: NOW,
    deleted_at: null,
    ...overrides,
  };
}

function serverTransport(
  id: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id,
    trip_id: tripId,
    mode: 'flight',
    carrier: null,
    number: null,
    from_name: null,
    to_name: null,
    from_code: null,
    to_code: null,
    terminal: null,
    gate: null,
    platform: null,
    coach: null,
    seat: null,
    travel_class: null,
    version: 1,
    server_seq: 8,
    created_at: NOW,
    updated_at: NOW,
    deleted_at: null,
    ...overrides,
  };
}

function serverStay(id: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    trip_id: tripId,
    name: 'Hotel Astoria',
    address: null,
    timezone: 'Europe/Budapest',
    check_in_date: '2026-05-01',
    check_in_time: null,
    check_out_date: '2026-05-03',
    check_out_time: null,
    booking_ref: null,
    booking_url: null,
    cost_minor: null,
    cost_currency: null,
    version: 1,
    server_seq: 9,
    created_at: NOW,
    updated_at: NOW,
    deleted_at: null,
    ...overrides,
  };
}

function page(
  changes: { entity: string; row: Record<string, unknown> }[],
  hasMore = false,
): { data: unknown } {
  return {
    data: {
      changes: changes.map((c) => ({ ...c, serverSeq: c.row.server_seq })),
      nextCursor: Math.max(...changes.map((c) => Number(c.row.server_seq))),
      hasMore,
    },
  };
}

const appliedAll = async (_p: string, body: { mutations: unknown[] }): Promise<unknown> => ({
  data: {
    results: body.mutations.map((_, i) => ({ status: 'applied', version: 1, serverSeq: i + 1 })),
  },
});

async function syncAll(client: FakeClient): Promise<void> {
  for (let round = 0; round < 10 && (await getOutboxEntries(db)).length > 0; round += 1) {
    const count = (await getOutboxEntries(db)).length;
    client.postAuth.mockImplementationOnce(appliedAll);
    await pushOutbox(db, client as never);
    if (count === (await getOutboxEntries(db)).length) break;
  }
  client.postAuth.mockReset();
}

const conflictResult = (current: Record<string, unknown>): { data: unknown } => ({
  data: { results: [{ status: 'conflict', current }] },
});

describe('pull', () => {
  it('applies stays, transport details and their tombstones', async () => {
    const client = fakeClient();
    client.getAuth.mockResolvedValueOnce(
      page([
        { entity: 'itinerary_items', row: serverItem('i1', { server_seq: 7 }) },
        { entity: 'transport', row: serverTransport('i1', { server_seq: 8, seat: '14C' }) },
        { entity: 'stays', row: serverStay('s1', { server_seq: 9 }) },
        { entity: 'stays', row: serverStay('s2', { server_seq: 10, deleted_at: NOW }) },
      ]),
    );
    await pullChanges(db, client as never);

    expect(await getActiveTransport(db, 'i1')).toMatchObject({ seat: '14C', mode: 'flight' });
    expect((await getStaysByTripId(db, tripId)).map((s) => s.id)).toEqual(['s1']);
    expect(await getStayById(db, 's2')).toBeNull();
    expect(await getMaxServerSeq(db)).toBe(10);
  });

  it('does not clobber a stay or detail with an unsent local edit', async () => {
    const id = await createStay(db, {
      tripId,
      name: 'Yerel otel',
      checkInDate: '2026-05-01',
      checkOutDate: '2026-05-02',
    });
    const client = fakeClient();
    client.getAuth.mockResolvedValueOnce(
      page([{ entity: 'stays', row: serverStay(id, { name: 'Sunucu oteli', server_seq: 11 }) }]),
    );
    await pullChanges(db, client as never);
    expect((await getStayById(db, id))?.name).toBe('Yerel otel');
  });

  it('rejects a malformed transport row and leaves the replica unchanged', async () => {
    const client = fakeClient();
    client.getAuth.mockResolvedValueOnce(
      page([
        { entity: 'itinerary_items', row: serverItem('ok', { server_seq: 7 }) },
        { entity: 'transport', row: serverTransport('ok', { mode: 'rocket', server_seq: 8 }) },
      ]),
    );
    await expect(pullChanges(db, client as never)).rejects.toThrow();
    expect(await getItemById(db, 'ok')).toBeNull();
  });

  it('a transport detail that arrives before its item in the same page is fine', async () => {
    const client = fakeClient();
    client.getAuth.mockResolvedValueOnce(
      page([
        { entity: 'transport', row: serverTransport('late-parent', { server_seq: 5 }) },
        { entity: 'itinerary_items', row: serverItem('late-parent', { server_seq: 9 }) },
      ]),
    );
    await pullChanges(db, client as never);
    expect(await getActiveTransport(db, 'late-parent')).not.toBeNull();
  });

  // The engine fetches all pages first and applies them in one transaction, so a child on an
  // earlier page than its parent still satisfies the deferred foreign keys at the single COMMIT.
  it('applies a detail whose item arrives on a later page', async () => {
    const client = fakeClient();
    client.getAuth.mockResolvedValueOnce(
      page([{ entity: 'transport', row: serverTransport('split', { server_seq: 5 }) }], true),
    );
    client.getAuth.mockResolvedValueOnce(
      page([{ entity: 'itinerary_items', row: serverItem('split', { server_seq: 9 }) }]),
    );
    const result = await pullChanges(db, client as never);
    expect(result).toEqual({ pulled: 2, error: null });
    expect(await getActiveTransport(db, 'split')).not.toBeNull();
    expect(await getCursor(db)).toBe(9);
  });

  it('applies several children that precede their parents across many pages', async () => {
    const client = fakeClient();
    client.getAuth.mockResolvedValueOnce(
      page(
        [
          { entity: 'transport', row: serverTransport('a', { server_seq: 5 }) },
          { entity: 'transport', row: serverTransport('b', { server_seq: 6 }) },
        ],
        true,
      ),
    );
    client.getAuth.mockResolvedValueOnce(
      page([{ entity: 'transport', row: serverTransport('c', { server_seq: 7 }) }], true),
    );
    client.getAuth.mockResolvedValueOnce(
      page([
        { entity: 'itinerary_items', row: serverItem('a', { server_seq: 10 }) },
        { entity: 'itinerary_items', row: serverItem('b', { server_seq: 11 }) },
        { entity: 'itinerary_items', row: serverItem('c', { server_seq: 12 }) },
      ]),
    );
    const result = await pullChanges(db, client as never);
    expect(result.error).toBeNull();
    for (const id of ['a', 'b', 'c']) {
      expect(await getActiveTransport(db, id)).not.toBeNull();
    }
    expect(client.getAuth.mock.calls.map((c) => c[0])).toEqual([
      expect.stringContaining('cursor=0'),
      expect.stringContaining('cursor=6'),
      expect.stringContaining('cursor=7'),
    ]);
    expect(await getCursor(db)).toBe(12);
  });

  it('leaves cursor and data untouched when a later page fails, and a retry succeeds', async () => {
    const cursorBefore = await getCursor(db);
    const client = fakeClient();
    client.getAuth.mockResolvedValueOnce(
      page([{ entity: 'itinerary_items', row: serverItem('x', { server_seq: 7 }) }], true),
    );
    client.getAuth.mockResolvedValueOnce({
      error: { status: 0, code: 'NETWORK', message: 'offline' },
    });
    const failed = await pullChanges(db, client as never);
    expect(failed.error).not.toBeNull();
    expect(failed.pulled).toBe(0);
    expect(await getItemById(db, 'x')).toBeNull();
    expect(await getCursor(db)).toBe(cursorBefore);

    client.getAuth.mockResolvedValueOnce(
      page([{ entity: 'itinerary_items', row: serverItem('x', { server_seq: 7 }) }], true),
    );
    client.getAuth.mockResolvedValueOnce(
      page([{ entity: 'transport', row: serverTransport('x', { server_seq: 8 }) }]),
    );
    const retry = await pullChanges(db, client as never);
    expect(retry).toEqual({ pulled: 2, error: null });
    expect(await getItemById(db, 'x')).not.toBeNull();
    expect(await getCursor(db)).toBe(8);
  });
});

describe('push', () => {
  it('sends the item before its detail and a stay after its trip', async () => {
    await createStay(db, {
      tripId,
      name: 'Hotel',
      checkInDate: '2026-05-01',
      checkOutDate: '2026-05-02',
    });
    await createTransport(db, { tripId, mode: 'flight', departureDate: '2026-05-01' });
    const client = fakeClient();
    client.postAuth.mockImplementationOnce(appliedAll);

    await pushOutbox(db, client as never);

    const sent = (client.postAuth.mock.calls[0]?.[1].mutations as { entity: string }[]).map(
      (m) => m.entity,
    );
    expect(sent.indexOf('trips')).toBe(0);
    expect(sent.indexOf('stays')).toBeGreaterThan(sent.indexOf('trips'));
    expect(sent.at(-2)).toBe('itinerary_items');
    expect(sent.at(-1)).toBe('transport');
    expect(await getOutboxEntries(db)).toHaveLength(0);
    expect((await getStaysByTripId(db, tripId))[0]).toMatchObject({ version: 1 });
  });

  it('the item and detail creates are queued together or not at all', async () => {
    await db.execAsync('DROP TABLE transport');
    const before = (await getOutboxEntries(db)).length;
    await expect(
      createTransport(db, { tripId, mode: 'flight', departureDate: '2026-05-01' }),
    ).rejects.toThrow();
    expect(await getOutboxEntries(db)).toHaveLength(before);
    expect(await db.getAllAsync('SELECT id FROM itinerary_items')).toHaveLength(0);
  });
});

describe('conflicts', () => {
  it('surfaces a contested transport field with a Turkish label', async () => {
    const client = fakeClient();
    const id = await createTransport(db, {
      tripId,
      mode: 'flight',
      departureDate: '2026-05-01',
      seat: '1A',
    });
    await syncAll(client);
    await updateTransport(db, id, { seat: '14C' });
    client.postAuth.mockResolvedValueOnce(
      conflictResult(serverTransport(id, { seat: '22F', version: 4, server_seq: 12 })),
    );

    const result = await pushOutbox(db, client as never);

    expect(result.conflicts).toBe(1);
    const [conflict] = await getConflictsForEntity(db, 'transport', id);
    expect(conflict).toMatchObject({
      field_name: 'seat',
      my_value: JSON.stringify('14C'),
      their_value: JSON.stringify('22F'),
    });
    expect(fieldLabel('seat')).toBe('Koltuk');
    expect(fieldLabel('travel_class')).toBe('Sınıf');
    expect((await getActiveTransport(db, id))?.seat).toBe('22F');
    expect(await getRecordTitle(db, 'transport', id)).toBe('Uçak');

    await resolveConflict(db, 'transport', id, { seat: 'mine' });
    const [entry] = await getOutboxEntries(db);
    expect(entry).toMatchObject({ entity: 'transport', op: 'update', base_version: 4 });
    expect(JSON.parse(entry?.patch ?? '{}')).toEqual({ seat: '14C' });
  });

  it('surfaces a contested stay field and keeps the cost pair together', async () => {
    const client = fakeClient();
    const id = await createStay(db, {
      tripId,
      name: 'Hotel',
      checkInDate: '2026-05-01',
      checkOutDate: '2026-05-03',
      costMinor: 100,
      costCurrency: 'EUR',
    });
    await syncAll(client);
    await updateStay(db, id, { costMinor: 200 });
    client.postAuth.mockResolvedValueOnce(
      conflictResult(
        serverStay(id, { cost_minor: 300, cost_currency: 'EUR', version: 3, server_seq: 13 }),
      ),
    );
    await pushOutbox(db, client as never);

    const fields = (await getConflictsForEntity(db, 'stays', id)).map((c) => c.field_name);
    expect(fields.sort()).toEqual(['cost_currency', 'cost_minor']);
    expect(fieldLabel('check_in_date')).toBe('Giriş tarihi');

    await resolveConflict(db, 'stays', id, { cost_minor: 'mine' });
    const [entry] = await getOutboxEntries(db);
    expect(Object.keys(JSON.parse(entry?.patch ?? '{}')).sort()).toEqual([
      'cost_currency',
      'cost_minor',
    ]);
    expect(await getAllConflicts(db)).toHaveLength(0);
  });

  const rawDetail = (
    id: string,
  ): Promise<{ seat: string | null; carrier: string | null; deleted_at: string | null } | null> =>
    db.getFirstAsync('SELECT seat, carrier, deleted_at FROM transport WHERE id = ?', id);
  const transportEntries = async (): Promise<number> =>
    (await getOutboxEntries(db)).filter((e) => e.entity === 'transport').length;

  it('keeps the detail when a transport delete conflicts and the updated item is kept', async () => {
    const client = fakeClient();
    const id = await createTransport(db, {
      tripId,
      mode: 'flight',
      departureDate: '2026-05-01',
      seat: '14C',
      carrier: 'TK',
    });
    await syncAll(client);
    await deleteItem(db, id);
    expect(await transportEntries()).toBe(0);
    expect((await rawDetail(id))?.deleted_at).not.toBeNull();

    client.postAuth.mockResolvedValueOnce(
      conflictResult(serverItem(id, { title: 'Başka cihaz', version: 3, server_seq: 12 })),
    );
    await pushOutbox(db, client as never);
    expect((await getAllConflicts(db))[0]?.conflict_type).toBe('edit_vs_delete');

    await resolveConflict(db, 'itinerary_items', id, { __record__: 'theirs' });

    expect(await rawDetail(id)).toMatchObject({ seat: '14C', carrier: 'TK', deleted_at: null });
    expect(await getActiveTransport(db, id)).toMatchObject({ seat: '14C' });
    expect(await transportEntries()).toBe(0);
  });

  it('keeps the detail when a kind change conflict is resolved as theirs', async () => {
    const client = fakeClient();
    const id = await createTransport(db, {
      tripId,
      mode: 'flight',
      departureDate: '2026-05-01',
      seat: '14C',
    });
    await syncAll(client);
    await updateItem(db, id, { kind: 'activity' });
    expect(await transportEntries()).toBe(0);
    client.postAuth.mockResolvedValueOnce(
      conflictResult(serverItem(id, { kind: 'meal', version: 3, server_seq: 12 })),
    );
    await pushOutbox(db, client as never);
    await resolveConflict(db, 'itinerary_items', id, { kind: 'theirs' });

    expect(await rawDetail(id)).toMatchObject({ seat: '14C', deleted_at: null });
    expect(await transportEntries()).toBe(0);
  });

  it('a plain delete leaves the detail tombstoned after the server tombstones are pulled', async () => {
    const client = fakeClient();
    const id = await createTransport(db, { tripId, mode: 'flight', departureDate: '2026-05-01' });
    await syncAll(client);
    await deleteItem(db, id);
    await syncAll(client);
    client.getAuth.mockResolvedValueOnce(
      page([
        { entity: 'transport', row: serverTransport(id, { server_seq: 20, deleted_at: NOW }) },
        { entity: 'itinerary_items', row: serverItem(id, { server_seq: 21, deleted_at: NOW }) },
      ]),
    );
    await pullChanges(db, client as never);

    expect((await rawDetail(id))?.deleted_at).not.toBeNull();
    expect(await getActiveTransport(db, id)).toBeNull();
    expect(await transportEntries()).toBe(0);
  });

  it('restoring a transport item deleted elsewhere carries its detail to the new copy', async () => {
    const client = fakeClient();
    const id = await createTransport(db, {
      tripId,
      mode: 'flight',
      departureDate: '2026-05-01',
      seat: '1A',
      carrier: 'TK',
    });
    await syncAll(client);
    await updateItem(db, id, { title: 'Düzenlenmiş uçuş' });
    client.postAuth.mockResolvedValueOnce(
      conflictResult(serverItem(id, { deleted_at: NOW, version: 3, server_seq: 14 })),
    );
    await pushOutbox(db, client as never);
    await db.runAsync('UPDATE transport SET deleted_at = ? WHERE id = ?', NOW, id);
    expect((await getAllConflicts(db))[0]?.conflict_type).toBe('delete_vs_edit');

    await resolveConflict(db, 'itinerary_items', id, { __record__: 'mine' });

    const entries = await getOutboxEntries(db);
    expect(entries.map((e) => `${e.entity}:${e.op}`)).toEqual([
      'itinerary_items:create',
      'transport:create',
    ]);
    const [item, detail] = entries;
    expect(detail?.entity_id).toBe(item?.entity_id);
    expect(detail?.entity_id).not.toBe(id);
    expect(JSON.parse(detail?.patch ?? '{}')).toMatchObject({ seat: '1A', carrier: 'TK' });
    expect(await getActiveTransport(db, item?.entity_id ?? '')).toMatchObject({ seat: '1A' });
  });

  it('restoring the item carries my contested detail edit and closes its conflict', async () => {
    const client = fakeClient();
    const id = await createTransport(db, {
      tripId,
      mode: 'flight',
      departureDate: '2026-05-01',
      seat: '1A',
    });
    await syncAll(client);
    await updateTransport(db, id, { title: 'Yeni başlık', seat: '14C' });
    client.postAuth.mockResolvedValueOnce({
      data: {
        results: [
          { status: 'conflict', current: serverItem(id, { deleted_at: NOW, version: 3 }) },
          { status: 'conflict', current: serverTransport(id, { seat: '22F', version: 3 }) },
        ],
      },
    });
    await pushOutbox(db, client as never);
    expect((await getConflictsForEntity(db, 'transport', id)).map((c) => c.field_name)).toEqual([
      'seat',
    ]);

    await resolveConflict(db, 'itinerary_items', id, { __record__: 'mine' });

    const detail = (await getOutboxEntries(db)).find((e) => e.entity === 'transport');
    expect(detail?.op).toBe('create');
    expect(JSON.parse(detail?.patch ?? '{}')).toMatchObject({ seat: '14C' });
    expect(await getConflictsForEntity(db, 'transport', id)).toHaveLength(0);
  });

  it('asks about a stay deleted on another device and restores it as a copy', async () => {
    const client = fakeClient();
    const id = await createStay(db, {
      tripId,
      name: 'Hotel',
      checkInDate: '2026-05-01',
      checkOutDate: '2026-05-03',
    });
    await syncAll(client);
    await updateStay(db, id, { name: 'Düzenlenmiş otel' });
    client.postAuth.mockResolvedValueOnce(
      conflictResult(serverStay(id, { deleted_at: NOW, version: 3, server_seq: 14 })),
    );
    await pushOutbox(db, client as never);
    expect((await getAllConflicts(db))[0]?.conflict_type).toBe('delete_vs_edit');

    await resolveConflict(db, 'stays', id, { __record__: 'mine' });
    const [entry] = await getOutboxEntries(db);
    expect(entry).toMatchObject({ entity: 'stays', op: 'create' });
    expect(JSON.parse(entry?.patch ?? '{}')).toMatchObject({ name: 'Düzenlenmiş otel' });
  });
});
