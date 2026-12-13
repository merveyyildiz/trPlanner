import type { SQLiteDatabase } from 'expo-sqlite';

import type { apiClient } from '@/api/client';
import { initializeDatabase } from '@/features/data/schema';
import { createItem, deleteItem } from '@/features/itinerary/operations';
import { createMeal, updateMeal } from '@/features/meals/operations';
import { getActiveMealDetail } from '@/features/meals/repository';
import { createNote, deleteNote, updateNote } from '@/features/notes/operations';
import {
  getLiveNote,
  getNotesForTarget,
  getPinnedNotesByTripId,
  getVisibleNoteById,
} from '@/features/notes/repository';
import { createStay } from '@/features/stays/operations';
import { clearOutbox, getOutboxEntries } from '@/features/trips/outbox-repository';
import { createTrip, deleteTrip } from '@/features/trips/trip-operations';
import { getDaysByTripId, getMaxServerSeq } from '@/features/trips/trip-repository';
import { getCursor } from '@/features/trips/sync-meta-repository';
import { createTestDb } from '@/test-utils/sqlite-test-db';

import { fieldLabel, formatConflictValue, getRecordTitle } from '../conflict-labels';
import { getAllConflicts, getConflictsForEntity } from '../conflict-repository';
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

const NOW = '2026-01-01T00:00:00.000Z';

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

function serverItem(id: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    trip_id: tripId,
    day_id: dayId,
    kind: 'meal',
    title: 'Akşam yemeği',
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

function serverMeal(id: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    trip_id: tripId,
    meal_type: 'dinner',
    party_size: 2,
    website: null,
    version: 1,
    server_seq: 8,
    created_at: NOW,
    updated_at: NOW,
    deleted_at: null,
    ...overrides,
  };
}

function serverNote(id: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    trip_id: tripId,
    day_id: null,
    item_id: null,
    stay_id: null,
    body: 'Sunucu notu',
    pinned: false,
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

type Body = { mutations: { entity: string; op: string; entityId: string }[] };

const appliedAll = async (_p: string, body: Body): Promise<unknown> => ({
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

const entities = async (): Promise<string[]> =>
  (await getOutboxEntries(db)).map((e) => `${e.entity}:${e.op}`);

describe('pull', () => {
  it('applies meal details, notes and their tombstones; pinned arrives as a boolean', async () => {
    const client = fakeClient();
    client.getAuth.mockResolvedValueOnce(
      page([
        { entity: 'itinerary_items', row: serverItem('m1', { server_seq: 7 }) },
        { entity: 'meal_details', row: serverMeal('m1', { server_seq: 8, party_size: 4 }) },
        { entity: 'notes', row: serverNote('n1', { server_seq: 9, pinned: true }) },
        { entity: 'notes', row: serverNote('n2', { server_seq: 10, deleted_at: NOW }) },
        {
          entity: 'notes',
          row: serverNote('n3', { server_seq: 11, item_id: 'm1', body: 'öğe notu' }),
        },
      ]),
    );
    await pullChanges(db, client as never);

    expect(await getActiveMealDetail(db, 'm1')).toMatchObject({
      meal_type: 'dinner',
      party_size: 4,
    });
    expect((await getNotesForTarget(db, { kind: 'trip', tripId })).map((n) => n.id)).toEqual([
      'n1',
    ]);
    expect((await getPinnedNotesByTripId(db, tripId)).map((p) => p.note.id)).toEqual(['n1']);
    expect(await getVisibleNoteById(db, 'n2')).toBeNull();
    expect((await getNotesForTarget(db, { kind: 'item', itemId: 'm1' }))[0]?.body).toBe('öğe notu');
    expect(await getMaxServerSeq(db)).toBe(11);
  });

  it('is idempotent: pulling the same page twice leaves the same rows', async () => {
    const client = fakeClient();
    const same = (): { data: unknown } =>
      page([
        { entity: 'itinerary_items', row: serverItem('m1') },
        { entity: 'meal_details', row: serverMeal('m1') },
        { entity: 'notes', row: serverNote('n1', { pinned: true }) },
      ]);
    client.getAuth.mockResolvedValueOnce(same());
    await pullChanges(db, client as never);
    const snapshot = JSON.stringify(await db.getAllAsync('SELECT * FROM notes'));
    client.getAuth.mockResolvedValueOnce(same());
    await pullChanges(db, client as never);
    expect(JSON.stringify(await db.getAllAsync('SELECT * FROM notes'))).toBe(snapshot);
    expect(await db.getAllAsync('SELECT id FROM meal_details')).toHaveLength(1);
  });

  it('applies a note and a detail whose parents arrive later in the same pull', async () => {
    const client = fakeClient();
    client.getAuth.mockResolvedValueOnce(
      page(
        [
          { entity: 'meal_details', row: serverMeal('late', { server_seq: 5 }) },
          { entity: 'notes', row: serverNote('n1', { item_id: 'late', server_seq: 6 }) },
        ],
        true,
      ),
    );
    client.getAuth.mockResolvedValueOnce(
      page([{ entity: 'itinerary_items', row: serverItem('late', { server_seq: 9 }) }]),
    );
    const result = await pullChanges(db, client as never);
    expect(result).toEqual({ pulled: 3, error: null });
    expect(await getActiveMealDetail(db, 'late')).not.toBeNull();
    expect(await getVisibleNoteById(db, 'n1')).not.toBeNull();
    expect(await getCursor(db)).toBe(9);
  });

  it('a note re-targeted to the trip by the server replaces its day target', async () => {
    const id = await createNote(db, { target: { kind: 'day', dayId }, body: 'gün notu' });
    await clearOutbox(db);
    await db.runAsync('UPDATE notes SET version = 1 WHERE id = ?', id);
    const client = fakeClient();
    client.getAuth.mockResolvedValueOnce(
      page([
        {
          entity: 'notes',
          row: serverNote(id, { body: 'gün notu', day_id: null, version: 2, server_seq: 20 }),
        },
      ]),
    );
    await pullChanges(db, client as never);
    expect(await getLiveNote(db, id)).toMatchObject({ day_id: null, version: 2 });
    expect(await getNotesForTarget(db, { kind: 'trip', tripId })).toHaveLength(1);
  });

  it('does not clobber a note or detail with an unsent local edit', async () => {
    const note = await createNote(db, { target: { kind: 'trip', tripId }, body: 'yerel' });
    const meal = await createMeal(db, { tripId, dayId, title: 'Yerel', partySize: 2 });
    const client = fakeClient();
    client.getAuth.mockResolvedValueOnce(
      page([
        { entity: 'notes', row: serverNote(note, { body: 'sunucu', server_seq: 30 }) },
        { entity: 'meal_details', row: serverMeal(meal, { party_size: 9, server_seq: 31 }) },
      ]),
    );
    await pullChanges(db, client as never);
    expect((await getLiveNote(db, note))?.body).toBe('yerel');
    expect((await getActiveMealDetail(db, meal))?.party_size).toBe(2);
  });

  it('rejects a malformed note and leaves the replica unchanged', async () => {
    const client = fakeClient();
    client.getAuth.mockResolvedValueOnce(
      page([
        { entity: 'notes', row: serverNote('ok', { server_seq: 7 }) },
        { entity: 'notes', row: serverNote('bad', { body: 5, server_seq: 8 }) },
      ]),
    );
    await expect(pullChanges(db, client as never)).rejects.toThrow();
    expect(await getVisibleNoteById(db, 'ok')).toBeNull();
  });
});

describe('push', () => {
  it('sends item, then meal detail, then notes, with a boolean pinned in the patch', async () => {
    const meal = await createMeal(db, { tripId, dayId, title: 'Akşam', mealType: 'dinner' });
    await createNote(db, { target: { kind: 'item', itemId: meal }, body: 'x', pinned: true });
    await createNote(db, { target: { kind: 'trip', tripId }, body: 'y' });
    const client = fakeClient();
    client.postAuth.mockImplementationOnce(appliedAll);

    await pushOutbox(db, client as never);

    const sent = (
      client.postAuth.mock.calls[0]?.[1] as { mutations: { entity: string; patch: unknown }[] }
    ).mutations;
    expect(sent.map((m) => m.entity)).toEqual([
      'trips',
      'destinations',
      'trip_days',
      'trip_days',
      'trip_days',
      'trip_days',
      'trip_days',
      'itinerary_items',
      'meal_details',
      'notes',
      'notes',
    ]);
    expect(sent[9]?.patch).toMatchObject({ pinned: true, item_id: meal });
    expect(await getOutboxEntries(db)).toHaveLength(0);
    expect(
      (
        await getLiveNote(
          db,
          sent.length === 0
            ? ''
            : ((await db.getFirstAsync<{ id: string }>("SELECT id FROM notes WHERE body = 'x'"))
                ?.id ?? ''),
        )
      )?.version,
    ).toBe(1);
  });

  it('the meal item and detail creates are queued together or not at all', async () => {
    await db.execAsync('DROP TABLE meal_details');
    await clearOutbox(db);
    await expect(createMeal(db, { tripId, dayId, title: 'X' })).rejects.toThrow();
    expect(await getOutboxEntries(db)).toHaveLength(0);
  });
});

describe('field conflicts', () => {
  it('a contested note body is labelled and can be kept as mine; pinned stays boolean', async () => {
    const client = fakeClient();
    const id = await createNote(db, { target: { kind: 'trip', tripId }, body: 'ilk' });
    await syncAll(client);
    await updateNote(db, id, { body: 'benim', pinned: true });
    client.postAuth.mockResolvedValueOnce(
      conflictResult(serverNote(id, { body: 'onların', version: 4, server_seq: 12 })),
    );

    const result = await pushOutbox(db, client as never);

    expect(result.conflicts).toBe(1);
    const [conflict] = await getConflictsForEntity(db, 'notes', id);
    expect(conflict).toMatchObject({
      field_name: 'body',
      my_value: JSON.stringify('benim'),
      their_value: JSON.stringify('onların'),
    });
    expect(fieldLabel('body')).toBe('Not metni');
    expect(fieldLabel('pinned')).toBe('Sabitlenmiş');
    expect(await getRecordTitle(db, 'notes', id)).toBe('onların');
    expect((await getLiveNote(db, id))?.body).toBe('onların');
    // The uncontested pinned edit stays queued against the server version.
    const [kept] = await getOutboxEntries(db);
    expect(JSON.parse(kept?.patch ?? '{}')).toEqual({ pinned: true });
    expect(kept).toMatchObject({ base_version: 4 });

    await resolveConflict(db, 'notes', id, { body: 'mine' });
    expect(await getAllConflicts(db)).toHaveLength(0);
    const patches = (await getOutboxEntries(db)).map((e) => JSON.parse(e.patch));
    // The uncontested pinned edit that stayed queued is folded into the same update.
    expect(patches).toContainEqual({ body: 'benim', pinned: true });
    expect((await getLiveNote(db, id))?.body).toBe('benim');
    expect(formatConflictValue('true', 'pinned')).toBe('Evet');
    expect(formatConflictValue('"dinner"', 'meal_type')).toBe('Akşam');
  });

  it('a contested meal field is labelled; a contested pinned flag resolves to a boolean', async () => {
    const client = fakeClient();
    const id = await createMeal(db, {
      tripId,
      dayId,
      title: 'Akşam',
      mealType: 'dinner',
      partySize: 2,
    });
    await createNote(db, { target: { kind: 'item', itemId: id }, body: 'n' });
    await syncAll(client);
    await updateMeal(db, id, { partySize: 3, mealType: 'lunch' });
    client.postAuth.mockResolvedValueOnce(
      conflictResult(
        serverMeal(id, { party_size: 6, meal_type: 'dinner', version: 3, server_seq: 13 }),
      ),
    );
    await pushOutbox(db, client as never);

    const fields = (await getConflictsForEntity(db, 'meal_details', id)).map((c) => c.field_name);
    expect(fields).toEqual(['party_size']);
    expect(fieldLabel('party_size')).toBe('Kişi sayısı');
    expect(fieldLabel('meal_type')).toBe('Öğün');
    expect(fieldLabel('website')).toBe('Web sitesi');
    expect(await getRecordTitle(db, 'meal_details', id)).toBe(
      'Akşam yemeği'.length > 0 ? 'Akşam' : '',
    );
    expect((await getActiveMealDetail(db, id))?.party_size).toBe(6);

    await resolveConflict(db, 'meal_details', id, { party_size: 'mine' });
    const entries = (await getOutboxEntries(db)).filter((e) => e.entity === 'meal_details');
    expect(entries.map((e) => JSON.parse(e.patch))).toContainEqual({
      meal_type: 'lunch',
      party_size: 3,
    });
  });

  it('a pinned edit against a changed body rebases without asking and stays a boolean', async () => {
    const client = fakeClient();
    const id = await createNote(db, { target: { kind: 'trip', tripId }, body: 'ilk' });
    await syncAll(client);
    await updateNote(db, id, { pinned: true });
    client.postAuth.mockResolvedValueOnce(
      conflictResult(serverNote(id, { body: 'uzakta değişti', version: 2, server_seq: 18 })),
    );
    const first = await pushOutbox(db, client as never);
    expect(first).toMatchObject({ rebased: 1, conflicts: 0 });
    expect(await getAllConflicts(db)).toHaveLength(0);
    expect(await getLiveNote(db, id)).toMatchObject({ body: 'uzakta değişti', pinned: true });

    client.postAuth.mockImplementationOnce(appliedAll);
    await pushOutbox(db, client as never);
    const sent = (
      client.postAuth.mock.calls.at(-1)?.[1] as {
        mutations: { patch: unknown; baseVersion: number }[];
      }
    ).mutations;
    expect(sent[0]).toMatchObject({ patch: { pinned: true }, baseVersion: 2 });
  });
});

describe('delete vs edit', () => {
  it('remote note delete + my edit: restore with my edits queues a fresh note create', async () => {
    const client = fakeClient();
    const id = await createNote(db, {
      target: { kind: 'day', dayId },
      body: 'ilk',
      pinned: true,
    });
    await syncAll(client);
    await updateNote(db, id, { body: 'düzenlenmiş' });
    client.postAuth.mockResolvedValueOnce(
      conflictResult(
        serverNote(id, {
          day_id: dayId,
          pinned: true,
          deleted_at: NOW,
          version: 3,
          server_seq: 15,
        }),
      ),
    );
    await pushOutbox(db, client as never);
    expect((await getAllConflicts(db))[0]?.conflict_type).toBe('delete_vs_edit');

    await resolveConflict(db, 'notes', id, { [RECORD_RESOLUTION_KEY]: 'mine' });

    const [entry] = await getOutboxEntries(db);
    expect(entry).toMatchObject({ entity: 'notes', op: 'create' });
    expect(entry?.entity_id).not.toBe(id);
    expect(JSON.parse(entry?.patch ?? '{}')).toEqual({
      trip_id: tripId,
      day_id: dayId,
      item_id: null,
      stay_id: null,
      body: 'düzenlenmiş',
      pinned: true,
    });
    expect(await getVisibleNoteById(db, entry?.entity_id ?? '')).toMatchObject({
      body: 'düzenlenmiş',
      pinned: true,
    });
  });

  it('restoring a note whose item was deleted remotely re-targets the copy to the trip', async () => {
    const client = fakeClient();
    await syncAll(client);
    client.getAuth.mockResolvedValueOnce(
      page([
        { entity: 'itinerary_items', row: serverItem('m1', { server_seq: 7 }) },
        { entity: 'notes', row: serverNote('n1', { server_seq: 9, item_id: 'm1', body: 'ilk' }) },
      ]),
    );
    await pullChanges(db, client as never);
    await updateNote(db, 'n1', { body: 'düzenlenmiş' });
    client.getAuth.mockResolvedValueOnce(
      page([
        {
          entity: 'itinerary_items',
          row: serverItem('m1', { server_seq: 20, version: 2, deleted_at: NOW }),
        },
      ]),
    );
    await pullChanges(db, client as never);
    client.postAuth.mockResolvedValueOnce(
      conflictResult(
        serverNote('n1', {
          item_id: 'm1',
          deleted_at: NOW,
          version: 3,
          server_seq: 21,
        }),
      ),
    );
    await pushOutbox(db, client as never);
    expect((await getAllConflicts(db))[0]?.conflict_type).toBe('delete_vs_edit');

    await resolveConflict(db, 'notes', 'n1', { [RECORD_RESOLUTION_KEY]: 'mine' });

    const entry = (await getOutboxEntries(db)).find((e) => e.entity === 'notes');
    expect(entry).toMatchObject({ op: 'create' });
    expect(JSON.parse(entry?.patch ?? '{}')).toMatchObject({
      day_id: null,
      item_id: null,
      stay_id: null,
      body: 'düzenlenmiş',
    });
    expect(await getNotesForTarget(db, { kind: 'trip', tripId })).toEqual([
      expect.objectContaining({ id: entry?.entity_id, body: 'düzenlenmiş' }),
    ]);
  });

  it('my note delete + remote edit: delete anyway queues the delete, keep restores the note', async () => {
    const client = fakeClient();
    const id = await createNote(db, { target: { kind: 'trip', tripId }, body: 'ilk' });
    await syncAll(client);
    await deleteNote(db, id);
    client.postAuth.mockResolvedValueOnce(
      conflictResult(serverNote(id, { body: 'uzakta düzenlendi', version: 3, server_seq: 16 })),
    );
    await pushOutbox(db, client as never);
    expect((await getAllConflicts(db))[0]?.conflict_type).toBe('edit_vs_delete');
    expect((await getLiveNote(db, id))?.body).toBe('uzakta düzenlendi');

    await resolveConflict(db, 'notes', id, { [RECORD_RESOLUTION_KEY]: 'theirs' });
    expect(await getVisibleNoteById(db, id)).not.toBeNull();
    expect(await getOutboxEntries(db)).toHaveLength(0);
  });

  it('my meal item delete + remote edit: keeping the item keeps its detail, with no detail delete', async () => {
    const client = fakeClient();
    const id = await createMeal(db, {
      tripId,
      dayId,
      title: 'Akşam',
      mealType: 'dinner',
      partySize: 2,
    });
    await syncAll(client);
    await deleteItem(db, id);
    expect(await entities()).toEqual(['itinerary_items:delete']);
    expect(await getActiveMealDetail(db, id)).toBeNull();

    client.postAuth.mockResolvedValueOnce(
      conflictResult(serverItem(id, { title: 'Başka cihaz', version: 3, server_seq: 12 })),
    );
    await pushOutbox(db, client as never);
    await resolveConflict(db, 'itinerary_items', id, { [RECORD_RESOLUTION_KEY]: 'theirs' });

    expect(await getActiveMealDetail(db, id)).toMatchObject({ party_size: 2 });
    expect(await entities()).toEqual([]);
  });

  it('restoring a meal item deleted elsewhere carries its detail to the new copy', async () => {
    const client = fakeClient();
    const id = await createMeal(db, {
      tripId,
      dayId,
      title: 'Akşam',
      mealType: 'dinner',
      partySize: 5,
    });
    await syncAll(client);
    await updateMeal(db, id, { title: 'Düzenlenmiş' });
    client.postAuth.mockResolvedValueOnce(
      conflictResult(serverItem(id, { deleted_at: NOW, version: 3, server_seq: 14 })),
    );
    await pushOutbox(db, client as never);
    await db.runAsync('UPDATE meal_details SET deleted_at = ? WHERE id = ?', NOW, id);

    await resolveConflict(db, 'itinerary_items', id, { [RECORD_RESOLUTION_KEY]: 'mine' });

    const entries = await getOutboxEntries(db);
    expect(entries.map((e) => `${e.entity}:${e.op}`)).toEqual([
      'itinerary_items:create',
      'meal_details:create',
    ]);
    expect(entries[1]?.entity_id).toBe(entries[0]?.entity_id);
    expect(JSON.parse(entries[1]?.patch ?? '{}')).toMatchObject({
      meal_type: 'dinner',
      party_size: 5,
    });
  });

  it('a meal detail deleted elsewhere cannot be restored on its own', async () => {
    const client = fakeClient();
    const id = await createMeal(db, { tripId, dayId, title: 'Akşam', partySize: 2 });
    await syncAll(client);
    await updateMeal(db, id, { partySize: 3 });
    client.postAuth.mockResolvedValueOnce(
      conflictResult(serverMeal(id, { deleted_at: NOW, version: 3, server_seq: 17 })),
    );
    await pushOutbox(db, client as never);

    await expect(
      resolveConflict(db, 'meal_details', id, { [RECORD_RESOLUTION_KEY]: 'mine' }),
    ).rejects.toThrow();
    expect(await getAllConflicts(db)).toHaveLength(1);
  });
});

describe('trip delete', () => {
  const tripDeleteConflicts =
    (current: Record<string, unknown>) =>
    async (_p: string, body: Body): Promise<unknown> => ({
      data: {
        results: body.mutations.map((m, i) =>
          m.entity === 'trips' && m.op === 'delete'
            ? { status: 'conflict', current }
            : { status: 'applied', version: 2, serverSeq: i + 1 },
        ),
      },
    });

  async function seed(
    client: FakeClient,
  ): Promise<{ meal: string; note: string; stayNote: string }> {
    const meal = await createMeal(db, { tripId, dayId, title: 'Akşam', mealType: 'dinner' });
    const stay = await createStay(db, {
      tripId,
      name: 'Hotel',
      checkInDate: '2026-05-01',
      checkOutDate: '2026-05-02',
    });
    const note = await createNote(db, {
      target: { kind: 'item', itemId: meal },
      body: 'öğün notu',
    });
    const stayNote = await createNote(db, { target: { kind: 'stay', stayId: stay }, body: 'otel' });
    await createNote(db, { target: { kind: 'trip', tripId }, body: 'genel', pinned: true });
    await syncAll(client);
    return { meal, note, stayNote };
  }

  it('keeping the trip after a conflicted delete restores its notes and meal details', async () => {
    const client = fakeClient();
    const { meal, note } = await seed(client);
    await deleteTrip(db, tripId);
    expect(await entities()).toEqual(['trips:delete']);
    expect(await getVisibleNoteById(db, note)).toBeNull();
    expect(await getActiveMealDetail(db, meal)).toBeNull();

    client.postAuth.mockImplementationOnce(
      tripDeleteConflicts({
        id: tripId,
        name: 'Başka cihazda düzenlendi',
        start_date: '2026-05-01',
        end_date: '2026-05-05',
        primary_timezone: 'Europe/Budapest',
        cover_url: null,
        version: 4,
        server_seq: 90,
        created_at: NOW,
        updated_at: NOW,
        deleted_at: null,
      }),
    );
    await pushOutbox(db, client as never);

    expect((await getAllConflicts(db))[0]?.conflict_type).toBe('edit_vs_delete');
    expect(await getVisibleNoteById(db, note)).not.toBeNull();
    expect(await getActiveMealDetail(db, meal)).not.toBeNull();
    expect((await getPinnedNotesByTripId(db, tripId)).map((p) => p.note.body)).toEqual(['genel']);
    expect(await getNotesForTarget(db, { kind: 'trip', tripId })).toHaveLength(1);
    expect(await entities()).toEqual([]);
  });

  it('a note deleted before the trip delete stays deleted when the trip is kept', async () => {
    const client = fakeClient();
    const { note, stayNote } = await seed(client);
    await deleteNote(db, note);
    await syncAll(client);
    // The restore finds children by the trip delete's own timestamp, so the two must differ.
    await new Promise((resolve) => setTimeout(resolve, 5));
    await deleteTrip(db, tripId);
    client.postAuth.mockImplementationOnce(
      tripDeleteConflicts({
        id: tripId,
        name: 'X',
        start_date: '2026-05-01',
        end_date: '2026-05-05',
        primary_timezone: 'Europe/Budapest',
        cover_url: null,
        version: 4,
        server_seq: 91,
        created_at: NOW,
        updated_at: NOW,
        deleted_at: null,
      }),
    );
    await pushOutbox(db, client as never);

    expect(await getVisibleNoteById(db, note)).toBeNull();
    expect(await getVisibleNoteById(db, stayNote)).not.toBeNull();
  });

  it('a pulled item tombstone keeps hiding its notes', async () => {
    const client = fakeClient();
    const id = await createItem(db, { tripId, dayId, kind: 'activity', title: 'Müze' });
    const note = await createNote(db, { target: { kind: 'item', itemId: id }, body: 'n' });
    await syncAll(client);
    client.getAuth.mockResolvedValueOnce(
      page([
        {
          entity: 'itinerary_items',
          row: serverItem(id, { kind: 'activity', deleted_at: NOW, version: 2, server_seq: 40 }),
        },
        {
          entity: 'notes',
          row: serverNote(note, { item_id: id, deleted_at: NOW, version: 2, server_seq: 41 }),
        },
      ]),
    );
    await pullChanges(db, client as never);
    expect(await getVisibleNoteById(db, note)).toBeNull();
    expect(await getLiveNote(db, note)).toBeNull();
  });
});
