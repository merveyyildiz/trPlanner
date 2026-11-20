import type { SQLiteDatabase } from 'expo-sqlite';

import type { apiClient } from '@/api/client';
import { initializeDatabase } from '@/features/data/schema';
import { createItem, updateItem } from '@/features/itinerary/operations';
import { getItemById, getItemsByDayId } from '@/features/itinerary/repository';
import { getOutboxEntries } from '@/features/trips/outbox-repository';
import { createTrip } from '@/features/trips/trip-operations';
import { getDaysByTripId, getMaxServerSeq } from '@/features/trips/trip-repository';
import { createTestDb } from '@/test-utils/sqlite-test-db';

import { getAllConflicts, getConflictsForEntity } from '../conflict-repository';
import { fieldLabel, getRecordTitle } from '../conflict-labels';
import { RECORD_RESOLUTION_KEY, resolveConflict } from '../conflict-resolver';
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
    name: 'Roma',
    startDate: '2026-05-01',
    endDate: '2026-05-02',
    primaryTimezone: 'Europe/Rome',
    destination: { name: 'Roma', countryCode: 'IT', timezone: 'Europe/Rome' },
  });
  dayId = (await getDaysByTripId(db, tripId))[0]?.id ?? '';
});

function serverItem(id: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    trip_id: tripId,
    day_id: dayId,
    kind: 'activity',
    title: 'Server',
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
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    deleted_at: null,
    ...overrides,
  };
}

function pullPage(rows: Record<string, unknown>[], hasMore = false): { data: unknown } {
  return {
    data: {
      changes: rows.map((row) => ({
        entity: 'itinerary_items',
        row,
        serverSeq: row.server_seq,
      })),
      nextCursor: Math.max(...rows.map((row) => Number(row.server_seq))),
      hasMore,
    },
  };
}

// Pushes everything queued so far as accepted, so later edits are real updates against version 1.
async function syncAll(client: FakeClient): Promise<void> {
  for (let round = 0; round < 10 && (await getOutboxEntries(db)).length > 0; round += 1) {
    const count = (await getOutboxEntries(db)).length;
    client.postAuth.mockImplementationOnce(
      async (_path: string, body: { mutations: unknown[] }) => ({
        data: {
          results: body.mutations.map((_, i) => ({
            status: 'applied',
            version: 1,
            serverSeq: i + 1,
          })),
        },
      }),
    );
    await pushOutbox(db, client);
    if (count === (await getOutboxEntries(db)).length) break;
  }
  client.postAuth.mockReset();
}

const conflictResult = (current: Record<string, unknown>): { data: unknown } => ({
  data: { results: [{ status: 'conflict', current }] },
});

describe('pull', () => {
  it('applies items, ideas and tombstones', async () => {
    const client = fakeClient();
    client.getAuth.mockResolvedValueOnce(
      pullPage([
        serverItem('i1', { sort_key: 'a0', server_seq: 1 }),
        serverItem('i2', { sort_key: 'a1', server_seq: 2, day_id: null, title: 'Fikir' }),
        serverItem('i3', { server_seq: 3, deleted_at: '2026-01-02T00:00:00.000Z' }),
      ]),
    );
    await pullChanges(db, client);

    expect((await getItemsByDayId(db, dayId)).map((i) => i.id)).toEqual(['i1']);
    expect(await getItemById(db, 'i2')).toMatchObject({ day_id: null, title: 'Fikir' });
    expect(await getItemById(db, 'i3')).toBeNull();
    expect(await getMaxServerSeq(db)).toBe(3);
  });

  it('shows pulled items strictly in sort_key order, not time order', async () => {
    const client = fakeClient();
    client.getAuth.mockResolvedValueOnce(
      pullPage([
        serverItem('late', {
          sort_key: 'a0',
          server_seq: 1,
          start_local: '2026-05-01T20:00',
          start_tz: 'Europe/Rome',
        }),
        serverItem('early', {
          sort_key: 'a1',
          server_seq: 2,
          start_local: '2026-05-01T07:00',
          start_tz: 'Europe/Rome',
        }),
      ]),
    );
    await pullChanges(db, client);
    expect((await getItemsByDayId(db, dayId)).map((i) => i.id)).toEqual(['late', 'early']);
  });

  it('does not clobber an item with an unsent local edit', async () => {
    const id = await createItem(db, { tripId, dayId, kind: 'note', title: 'Yerel' });
    const client = fakeClient();
    client.getAuth.mockResolvedValueOnce(
      pullPage([serverItem(id, { title: 'Sunucu', server_seq: 5 })]),
    );
    await pullChanges(db, client);
    expect((await getItemById(db, id))?.title).toBe('Yerel');
  });

  it('rejects a malformed item page and leaves the replica unchanged', async () => {
    const client = fakeClient();
    client.getAuth.mockResolvedValueOnce(
      pullPage([
        serverItem('ok', { server_seq: 1 }),
        serverItem('bad', { kind: 'stay', server_seq: 2 }),
      ]),
    );
    await expect(pullChanges(db, client)).rejects.toThrow();
    expect(await getItemById(db, 'ok')).toBeNull();
  });
});

describe('push', () => {
  it('sends parents before children: trips, destinations, trip_days, itinerary_items', async () => {
    await createItem(db, { tripId, dayId, kind: 'meal', title: 'Akşam yemeği' });
    const client = fakeClient();
    client.postAuth.mockImplementationOnce(async (_p: string, body: { mutations: unknown[] }) => ({
      data: {
        results: body.mutations.map((_, i) => ({
          status: 'applied',
          version: 1,
          serverSeq: i + 1,
        })),
      },
    }));

    await pushOutbox(db, client);

    const sent = client.postAuth.mock.calls[0]?.[1].mutations as { entity: string }[];
    expect(sent.map((m) => m.entity)).toEqual([
      'trips',
      'destinations',
      'trip_days',
      'trip_days',
      'itinerary_items',
    ]);
    expect(sent.at(-1)).toMatchObject({
      op: 'create',
      patch: { title: 'Akşam yemeği', kind: 'meal', day_id: dayId },
    });
    expect(await getOutboxEntries(db)).toHaveLength(0);
    expect((await getItemsByDayId(db, dayId))[0]).toMatchObject({ version: 1 });
  });
});

describe('conflicts on an item', () => {
  async function syncedItem(client: FakeClient, extra = {}): Promise<string> {
    const id = await createItem(db, {
      tripId,
      dayId,
      kind: 'activity',
      title: 'Kolezyum',
      ...extra,
    });
    await syncAll(client);
    return id;
  }

  it('surfaces a contested field with a Turkish label and applies the server copy', async () => {
    const client = fakeClient();
    const id = await syncedItem(client);
    await updateItem(db, id, { title: 'Benim başlığım' });
    client.postAuth.mockResolvedValueOnce(
      conflictResult(serverItem(id, { title: 'Sunucu başlığı', version: 4, server_seq: 9 })),
    );

    const result = await pushOutbox(db, client);

    expect(result.conflicts).toBe(1);
    const [conflict] = await getConflictsForEntity(db, 'itinerary_items', id);
    expect(conflict).toMatchObject({
      field_name: 'title',
      my_value: JSON.stringify('Benim başlığım'),
      their_value: JSON.stringify('Sunucu başlığı'),
    });
    expect(fieldLabel('title')).toBe('Başlık');
    expect(fieldLabel('start_local')).toBe('Başlangıç saati');
    expect(await getRecordTitle(db, 'itinerary_items', id)).toBe('Sunucu başlığı');
    expect((await getItemById(db, id))?.title).toBe('Sunucu başlığı');
    expect(await getOutboxEntries(db)).toHaveLength(0);

    // Keeping mine queues an update again.
    await resolveConflict(db, 'itinerary_items', id, { title: 'mine' });
    const [entry] = await getOutboxEntries(db);
    expect(JSON.parse(entry?.patch ?? '{}')).toEqual({ title: 'Benim başlığım' });
    expect(entry?.base_version).toBe(4);
  });

  it('keeps a time and its zone together when only one half differs from the server', async () => {
    const client = fakeClient();
    const id = await syncedItem(client, { startLocal: '2026-05-01T09:00' });
    await updateItem(db, id, { startLocal: '2026-05-01T10:00' });
    // The server changed an unrelated field, so the edit rebases; the zone equals mine already.
    client.postAuth.mockResolvedValueOnce(
      conflictResult(
        serverItem(id, {
          description: 'Sunucuda eklendi',
          start_local: '2026-05-01T09:00',
          start_tz: 'Europe/Rome',
          version: 3,
          server_seq: 8,
        }),
      ),
    );

    const result = await pushOutbox(db, client);

    expect(result.rebased).toBe(1);
    expect(await getAllConflicts(db)).toHaveLength(0);
    const [entry] = await getOutboxEntries(db);
    expect(JSON.parse(entry?.patch ?? '{}')).toEqual({
      start_local: '2026-05-01T10:00',
      start_tz: 'Europe/Rome',
    });
    expect(entry?.base_version).toBe(3);
  });

  it('contests the whole pair when one half is contested, and resolves it as a unit', async () => {
    const client = fakeClient();
    const id = await syncedItem(client, { startLocal: '2026-05-01T09:00' });
    await updateItem(db, id, { startLocal: '2026-05-01T10:00' });
    client.postAuth.mockResolvedValueOnce(
      conflictResult(
        serverItem(id, {
          start_local: '2026-05-01T11:00',
          start_tz: 'Europe/Rome',
          version: 3,
          server_seq: 8,
        }),
      ),
    );
    await pushOutbox(db, client);

    const fields = (await getConflictsForEntity(db, 'itinerary_items', id)).map(
      (c) => c.field_name,
    );
    expect(fields.sort()).toEqual(['start_local', 'start_tz']);

    await resolveConflict(db, 'itinerary_items', id, { start_local: 'mine' });
    const [entry] = await getOutboxEntries(db);
    expect(Object.keys(JSON.parse(entry?.patch ?? '{}')).sort()).toEqual([
      'start_local',
      'start_tz',
    ]);
  });

  it('asks about a delete on the other device and can restore the item as a copy', async () => {
    const client = fakeClient();
    const id = await syncedItem(client);
    await updateItem(db, id, { title: 'Düzenledim' });
    client.postAuth.mockResolvedValueOnce(
      conflictResult(
        serverItem(id, { deleted_at: '2026-02-01T00:00:00.000Z', version: 3, server_seq: 9 }),
      ),
    );
    await pushOutbox(db, client);
    expect((await getAllConflicts(db))[0]?.conflict_type).toBe('delete_vs_edit');

    await resolveConflict(db, 'itinerary_items', id, { [RECORD_RESOLUTION_KEY]: 'mine' });

    const [entry] = await getOutboxEntries(db);
    expect(entry).toMatchObject({ entity: 'itinerary_items', op: 'create' });
    expect(JSON.parse(entry?.patch ?? '{}')).toMatchObject({
      title: 'Düzenledim',
      trip_id: tripId,
    });
  });
});
