import type { SQLiteDatabase } from 'expo-sqlite';

import type { apiClient } from '@/api/client';
import { initializeDatabase } from '@/features/data/schema';
import { createItem } from '@/features/itinerary/operations';
import { getItemsByTripId } from '@/features/itinerary/repository';
import { createStay, deleteStay, updateStay } from '@/features/stays/operations';
import { getStaysByTripId } from '@/features/stays/repository';
import { createTransport } from '@/features/transport/operations';
import { getActiveTransport } from '@/features/transport/repository';
import { getOutboxEntries } from '@/features/trips/outbox-repository';
import { createTrip, deleteTrip, updateTrip } from '@/features/trips/trip-operations';
import {
  getDaysByTripId,
  getDestinationsByTripId,
  getTripById,
} from '@/features/trips/trip-repository';
import { createTestDb } from '@/test-utils/sqlite-test-db';

import { getAllConflicts } from '../conflict-repository';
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
const CHILD_TABLES = ['destinations', 'trip_days', 'itinerary_items', 'stays', 'transport'];

let db: SQLiteDatabase;
let tripId: string;
let itemId: string;
let stayId: string;
let transportId: string;

type Body = { mutations: { entity: string; op: string }[] };

const appliedAll = async (_path: string, body: Body): Promise<unknown> => ({
  data: {
    results: body.mutations.map((_, i) => ({ status: 'applied', version: 2, serverSeq: i + 1 })),
  },
});

async function syncAll(client: FakeClient): Promise<void> {
  for (let round = 0; round < 10 && (await getOutboxEntries(db)).length > 0; round += 1) {
    client.postAuth.mockImplementationOnce(appliedAll);
    await pushOutbox(db, client as never);
  }
  client.postAuth.mockReset();
}

/** Everything applies except the trip delete, which the other device's edit makes a conflict. */
const tripDeleteConflicts =
  (current: Record<string, unknown>) =>
  async (_path: string, body: Body): Promise<unknown> => ({
    data: {
      results: body.mutations.map((m, i) =>
        m.entity === 'trips' && m.op === 'delete'
          ? { status: 'conflict', current }
          : { status: 'applied', version: 2, serverSeq: i + 1 },
      ),
    },
  });

function serverTrip(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: tripId,
    name: 'Başka cihazda düzenlendi',
    start_date: '2026-05-01',
    end_date: '2026-05-02',
    primary_timezone: 'Europe/Budapest',
    cover_url: null,
    version: 4,
    server_seq: 90,
    created_at: NOW,
    updated_at: NOW,
    deleted_at: null,
    ...overrides,
  };
}

async function summary(): Promise<string[]> {
  return (await getOutboxEntries(db)).map((e) => `${e.entity}:${e.op}`);
}

async function liveChildCount(): Promise<number> {
  let total = 0;
  for (const table of CHILD_TABLES) {
    const row = await db.getFirstAsync<{ count: number }>(
      `SELECT COUNT(*) AS count FROM ${table} WHERE trip_id = ? AND deleted_at IS NULL`,
      tripId,
    );
    total += row?.count ?? 0;
  }
  return total;
}

beforeEach(async () => {
  db = createTestDb();
  await initializeDatabase(db);
  tripId = await createTrip(db, {
    name: 'Budapeşte',
    startDate: '2026-05-01',
    endDate: '2026-05-02',
    primaryTimezone: 'Europe/Budapest',
    destination: { name: 'Budapeşte', countryCode: 'HU', timezone: 'Europe/Budapest' },
  });
  const dayId = (await getDaysByTripId(db, tripId))[0]?.id ?? '';
  itemId = await createItem(db, { tripId, dayId, kind: 'activity', title: 'Müze' });
  stayId = await createStay(db, {
    tripId,
    name: 'Hotel Astoria',
    checkInDate: '2026-05-01',
    checkOutDate: '2026-05-02',
  });
  transportId = await createTransport(db, {
    tripId,
    mode: 'flight',
    departureDate: '2026-05-01',
    seat: '14C',
  });
});

describe('deleting a trip', () => {
  it('queues exactly one delete, for the trip, and hides every child locally', async () => {
    const client = fakeClient();
    await syncAll(client);
    expect(await liveChildCount()).toBeGreaterThan(0);

    await deleteTrip(db, tripId);

    expect(await summary()).toEqual(['trips:delete']);
    expect(await getTripById(db, tripId)).toBeNull();
    expect(await liveChildCount()).toBe(0);
    expect(await getItemsByTripId(db, tripId)).toHaveLength(0);
    expect(await getActiveTransport(db, transportId)).toBeNull();
  });

  it('drops everything queued for a trip that never reached the server', async () => {
    await deleteTrip(db, tripId);

    expect(await summary()).toEqual([]);
    expect(await liveChildCount()).toBe(0);
  });

  it('keeps pending child creates and edits queued ahead of the trip delete', async () => {
    const client = fakeClient();
    await syncAll(client);
    const dayId = (await getDaysByTripId(db, tripId))[0]?.id ?? '';
    await createItem(db, { tripId, dayId, kind: 'meal', title: 'Akşam yemeği' });
    await updateStay(db, stayId, { name: 'Düzenlenmiş otel' });

    await deleteTrip(db, tripId);

    expect(await summary()).toEqual(['itinerary_items:create', 'stays:update', 'trips:delete']);
  });

  it('does not fold the trip delete in front of child creates queued after a trip edit', async () => {
    const client = fakeClient();
    await syncAll(client);
    await updateTrip(db, tripId, { name: 'Yeni ad' });
    const dayId = (await getDaysByTripId(db, tripId))[0]?.id ?? '';
    await createItem(db, { tripId, dayId, kind: 'meal', title: 'Kahvaltı' });

    await deleteTrip(db, tripId);

    expect(await summary()).toEqual(['trips:update', 'itinerary_items:create', 'trips:delete']);
  });
});

describe('a trip delete that conflicts', () => {
  async function conflicted(client: FakeClient): Promise<void> {
    await syncAll(client);
    await deleteTrip(db, tripId);
  }

  it('brings every child back, with pending child edits, when the trip is kept', async () => {
    const client = fakeClient();
    await syncAll(client);
    const dayId = (await getDaysByTripId(db, tripId))[0]?.id ?? '';
    const newItem = await createItem(db, { tripId, dayId, kind: 'meal', title: 'Akşam yemeği' });
    await updateStay(db, stayId, { name: 'Düzenlenmiş otel' });
    await deleteTrip(db, tripId);

    client.postAuth.mockImplementationOnce(tripDeleteConflicts(serverTrip()));
    await pushOutbox(db, client as never);
    expect((await getAllConflicts(db))[0]?.conflict_type).toBe('edit_vs_delete');
    // The pending edits went out ahead of the trip delete, so nothing waits in the outbox.
    expect(await summary()).toEqual([]);

    await resolveConflict(db, 'trips', tripId, { [RECORD_RESOLUTION_KEY]: 'theirs' });

    expect((await getTripById(db, tripId))?.name).toBe('Başka cihazda düzenlendi');
    expect((await getItemsByTripId(db, tripId)).map((i) => i.id).sort()).toEqual(
      // A transport entry is an item too; its detail row is checked below.
      [itemId, newItem, transportId].sort(),
    );
    expect((await getStaysByTripId(db, tripId)).map((s) => s.name)).toEqual(['Düzenlenmiş otel']);
    expect(await getActiveTransport(db, transportId)).toMatchObject({ seat: '14C' });
    expect(await getDaysByTripId(db, tripId)).toHaveLength(2);
    expect(await getDestinationsByTripId(db, tripId)).toHaveLength(1);
    expect(await summary()).toEqual([]);
    expect(await getAllConflicts(db)).toHaveLength(0);
  });

  it('shows trip and children together while the conflict is open', async () => {
    const client = fakeClient();
    await conflicted(client);
    client.postAuth.mockImplementationOnce(tripDeleteConflicts(serverTrip()));
    await pushOutbox(db, client as never);

    expect(await getAllConflicts(db)).toHaveLength(1);
    expect((await getTripById(db, tripId))?.name).toBe('Başka cihazda düzenlendi');
    expect(await getDaysByTripId(db, tripId)).toHaveLength(2);
    expect(await getItemsByTripId(db, tripId)).toHaveLength(2);
    expect(await getStaysByTripId(db, tripId)).toHaveLength(1);
  });

  it('adds no duplicate day when dates are edited while the conflict is open', async () => {
    const client = fakeClient();
    await conflicted(client);
    client.postAuth.mockImplementationOnce(tripDeleteConflicts(serverTrip()));
    await pushOutbox(db, client as never);

    await updateTrip(db, tripId, { endDate: '2026-05-03' });
    const dates = (await getDaysByTripId(db, tripId)).map((d) => d.date);
    expect(dates.sort()).toEqual(['2026-05-01', '2026-05-02', '2026-05-03']);

    await resolveConflict(db, 'trips', tripId, { [RECORD_RESOLUTION_KEY]: 'theirs' });
    expect(await getDaysByTripId(db, tripId)).toHaveLength(3);
    expect(await getItemsByTripId(db, tripId)).toHaveLength(2);
  });

  it('deletes everything after delete anyway following a date edit made during the conflict', async () => {
    const client = fakeClient();
    await conflicted(client);
    client.postAuth.mockImplementationOnce(tripDeleteConflicts(serverTrip()));
    await pushOutbox(db, client as never);
    await updateTrip(db, tripId, { endDate: '2026-05-03' });

    await resolveConflict(db, 'trips', tripId, { [RECORD_RESOLUTION_KEY]: 'mine' });

    expect(await summary()).toEqual(['trips:update', 'trip_days:create', 'trips:delete']);
    expect(await liveChildCount()).toBe(0);

    // First round: the update applies (server version 2), so the delete is rebased onto it.
    client.postAuth.mockImplementationOnce(appliedAll);
    await pushOutbox(db, client as never);
    const [pendingDelete] = await getOutboxEntries(db);
    expect(`${pendingDelete?.entity}:${pendingDelete?.op}`).toBe('trips:delete');
    expect(pendingDelete?.base_version).toBe(2);

    client.postAuth.mockImplementationOnce(appliedAll);
    await pushOutbox(db, client as never);
    expect(await summary()).toEqual([]);

    const days = await db.getAllAsync<Record<string, unknown>>(
      'SELECT * FROM trip_days WHERE trip_id = ?',
      tripId,
    );
    expect(days).toHaveLength(3);
    const changes = days.map((row, i) => ({
      entity: 'trip_days',
      row: { ...row, version: 3, server_seq: 200 + i, deleted_at: NOW },
      serverSeq: 200 + i,
    }));
    client.getAuth.mockResolvedValueOnce({
      data: { changes, nextCursor: 202, hasMore: false },
    });
    await pullChanges(db, client as never);

    expect(await getDaysByTripId(db, tripId)).toHaveLength(0);
    expect(await liveChildCount()).toBe(0);
    expect(await summary()).toEqual([]);
  });

  it('survives delete anyway, a second conflict and keeping the trip', async () => {
    const client = fakeClient();
    await conflicted(client);
    client.postAuth.mockImplementationOnce(tripDeleteConflicts(serverTrip()));
    await pushOutbox(db, client as never);
    await resolveConflict(db, 'trips', tripId, { [RECORD_RESOLUTION_KEY]: 'mine' });
    expect(await liveChildCount()).toBe(0);

    client.postAuth.mockImplementationOnce(tripDeleteConflicts(serverTrip({ version: 5 })));
    await pushOutbox(db, client as never);
    expect(await getDaysByTripId(db, tripId)).toHaveLength(2);
    await resolveConflict(db, 'trips', tripId, { [RECORD_RESOLUTION_KEY]: 'theirs' });

    expect(await getDaysByTripId(db, tripId)).toHaveLength(2);
    expect(await getItemsByTripId(db, tripId)).toHaveLength(2);
    expect(await getStaysByTripId(db, tripId)).toHaveLength(1);
    expect(await summary()).toEqual([]);
  });

  it('moves items to the live day when a pulled day already holds a hidden day’s date', async () => {
    const client = fakeClient();
    await syncAll(client);
    const [day1] = await getDaysByTripId(db, tripId);
    const dayId = day1?.id ?? '';
    await deleteTrip(db, tripId);
    // Another device's day for the same date arrives while mine is hidden.
    await db.runAsync(
      `INSERT INTO trip_days (id, trip_id, date, timezone, title, destination_id, version,
         server_seq, created_at, updated_at, deleted_at)
       VALUES ('twin', ?, ?, ?, NULL, NULL, 1, 50, ?, ?, NULL)`,
      tripId,
      day1?.date ?? '',
      day1?.timezone ?? '',
      NOW,
      NOW,
    );
    client.postAuth.mockImplementationOnce(tripDeleteConflicts(serverTrip()));
    await pushOutbox(db, client as never);

    const live = await getDaysByTripId(db, tripId);
    expect(live.map((d) => d.id)).toContain('twin');
    expect(live.map((d) => d.id)).not.toContain(dayId);
    const item = (await getItemsByTripId(db, tripId)).find((i) => i.id === itemId);
    expect(item?.day_id).toBe('twin');
    // The activity and the transport entry both sat on that day.
    expect(await summary()).toEqual(['itinerary_items:update', 'itinerary_items:update']);
  });

  it('leaves a child deleted earlier on its own deleted when the trip is kept', async () => {
    const client = fakeClient();
    await syncAll(client);
    await deleteStay(db, stayId);
    // The restore finds children by the trip delete's own timestamp, so the two must differ.
    await new Promise((resolve) => setTimeout(resolve, 5));
    await deleteTrip(db, tripId);

    client.postAuth.mockImplementationOnce(tripDeleteConflicts(serverTrip()));
    await pushOutbox(db, client as never);
    await resolveConflict(db, 'trips', tripId, { [RECORD_RESOLUTION_KEY]: 'theirs' });

    expect(await getStaysByTripId(db, tripId)).toHaveLength(0);
    expect(await getItemsByTripId(db, tripId)).toHaveLength(2);
  });

  it('queues only the trip delete again when the user insists', async () => {
    const client = fakeClient();
    await conflicted(client);
    client.postAuth.mockImplementationOnce(tripDeleteConflicts(serverTrip()));
    await pushOutbox(db, client as never);

    await resolveConflict(db, 'trips', tripId, { [RECORD_RESOLUTION_KEY]: 'mine' });

    const entries = await getOutboxEntries(db);
    expect(entries.map((e) => `${e.entity}:${e.op}`)).toEqual(['trips:delete']);
    expect(entries[0]?.base_version).toBe(4);
    expect(await getTripById(db, tripId)).toBeNull();
    expect(await liveChildCount()).toBe(0);
  });
});

describe('pulling the server cascade of a trip delete', () => {
  it('ends consistent: tombstones everywhere, no live rows, empty outbox', async () => {
    const client = fakeClient();
    await syncAll(client);
    await deleteTrip(db, tripId);
    await syncAll(client);

    const changes: { entity: string; row: Record<string, unknown>; serverSeq: number }[] = [];
    let seq = 100;
    const tables: [string, string][] = [
      ['trips', 'trips'],
      ['destinations', 'destinations'],
      ['trip_days', 'trip_days'],
      ['itinerary_items', 'itinerary_items'],
      ['stays', 'stays'],
      ['transport', 'transport'],
    ];
    for (const [entity, table] of tables) {
      const rows = await db.getAllAsync<Record<string, unknown>>(`SELECT * FROM ${table}`);
      for (const row of rows) {
        seq += 1;
        changes.push({
          entity,
          row: { ...row, version: 3, server_seq: seq, deleted_at: NOW },
          serverSeq: seq,
        });
      }
    }
    client.getAuth.mockResolvedValueOnce({ data: { changes, nextCursor: seq, hasMore: false } });
    await pullChanges(db, client as never);

    expect(await getTripById(db, tripId)).toBeNull();
    expect(await liveChildCount()).toBe(0);
    expect(await summary()).toEqual([]);
    const stay = await db.getFirstAsync<{ version: number }>(
      'SELECT version FROM stays WHERE id = ?',
      stayId,
    );
    expect(stay?.version).toBe(3);
  });
});
