import type { SQLiteDatabase } from 'expo-sqlite';

import type { apiClient } from '@/api/client';
import { initializeDatabase, SCHEMA_VERSION } from '@/features/data/schema';
import { addToOutbox, clearOutbox, getOutboxEntries } from '@/features/trips/outbox-repository';
import { ensureDatabaseOwner, getCursor } from '@/features/trips/sync-meta-repository';
import { createTrip, deleteTrip, updateTrip } from '@/features/trips/trip-operations';
import {
  getAllTrips,
  getDaysByTripId,
  getTripById,
  getMaxServerSeq,
} from '@/features/trips/trip-repository';
import { CONFLICT_MARKER, type OutboxEntry } from '@/features/trips/trip-types';
import { createTestDb } from '@/test-utils/sqlite-test-db';

import { getConflictsForEntity } from '../conflict-repository';
import { pullChanges, pushOutbox, runSync, selectPushBatch } from '../sync-engine';

jest.mock('expo-crypto', () => ({
  randomUUID: (): string => require('node:crypto').randomUUID(),
}));

type FakeClient = {
  postAuth: jest.Mock;
  getAuth: jest.Mock;
};

function fakeClient(): FakeClient & typeof apiClient {
  const client = { postAuth: jest.fn(), getAuth: jest.fn(), post: jest.fn(), get: jest.fn() };
  return client as unknown as FakeClient & typeof apiClient;
}

const networkError = { error: { code: 'NETWORK_ERROR', message: 'offline', status: 0 } };

let db: SQLiteDatabase;

beforeEach(async () => {
  db = createTestDb();
  await initializeDatabase(db);
});

function appliedFor(count: number, startVersion = 1): { results: unknown[] } {
  return {
    results: Array.from({ length: count }, (_, i) => ({
      status: 'applied',
      version: startVersion,
      serverSeq: i + 1,
    })),
  };
}

// Pretends everything queued so far reached the server, so later edits are not coalesced into
// still-pending creates.
async function markAllSynced(database: SQLiteDatabase): Promise<void> {
  await clearOutbox(database);
  await database.runAsync('UPDATE trips SET version = 1');
  await database.runAsync('UPDATE trip_days SET version = 1');
}

describe('initializeDatabase', () => {
  it('is safe to run twice and records the schema version', async () => {
    await initializeDatabase(db);
    const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    expect(row?.user_version).toBe(SCHEMA_VERSION);
    expect(await getCursor(db)).toBe(0);
  });
});

describe('local operations', () => {
  it('creates a dated trip with its days and queues parent before children', async () => {
    const id = await createTrip(db, {
      name: '  Budapeşte ',
      startDate: '2026-05-01',
      endDate: '2026-05-03',
      primaryTimezone: 'Europe/Budapest',
    });

    const trip = await getTripById(db, id);
    expect(trip?.name).toBe('Budapeşte');
    expect(trip?.version).toBe(0);
    expect(await getDaysByTripId(db, id)).toHaveLength(3);

    const outbox = await getOutboxEntries(db);
    expect(outbox.map((e) => `${e.entity}:${e.op}`)).toEqual([
      'trips:create',
      'trip_days:create',
      'trip_days:create',
      'trip_days:create',
    ]);
    expect(JSON.parse(outbox[1]?.patch ?? '{}')).toMatchObject({
      trip_id: id,
      date: '2026-05-01',
      timezone: 'Europe/Budapest',
    });
  });

  it('creates an undated trip without days', async () => {
    const id = await createTrip(db, { name: 'Someday', primaryTimezone: 'Europe/Istanbul' });
    expect(await getDaysByTripId(db, id)).toHaveLength(0);
    expect(await getOutboxEntries(db)).toHaveLength(1);
  });

  it('rejects an end date before the start date and writes nothing', async () => {
    await expect(
      createTrip(db, {
        name: 'Bad',
        startDate: '2026-05-03',
        endDate: '2026-05-01',
        primaryTimezone: 'Europe/Istanbul',
      }),
    ).rejects.toThrow();
    expect(await getAllTrips(db)).toHaveLength(0);
    expect(await getOutboxEntries(db)).toHaveLength(0);
  });

  it('rolls back the row when the transaction fails midway', async () => {
    await expect(createTrip(db, { name: 'x', primaryTimezone: 'Not/AZone' })).rejects.toThrow();
    expect(await getAllTrips(db)).toHaveLength(0);
  });

  it('updates only changed fields and records the base snapshot', async () => {
    const id = await createTrip(db, { name: 'Old', primaryTimezone: 'Europe/Istanbul' });
    await markAllSynced(db);
    await updateTrip(db, id, { name: 'New', primaryTimezone: 'Europe/Istanbul' });

    const entries = await getOutboxEntries(db);
    const update = entries.find((e) => e.op === 'update');
    expect(JSON.parse(update?.patch ?? '{}')).toEqual({ name: 'New' });
    expect(JSON.parse(update?.base_snapshot ?? '{}')).toEqual({ name: 'Old' });
    expect(update?.base_version).toBe(1);
  });

  it('adds and removes days when the date range changes, keeping days that stay', async () => {
    const id = await createTrip(db, {
      name: 'Shift',
      startDate: '2026-05-01',
      endDate: '2026-05-03',
      primaryTimezone: 'Europe/Istanbul',
    });
    const before = await getDaysByTripId(db, id);
    const keptId = before.find((d) => d.date === '2026-05-02')?.id;
    await markAllSynced(db);

    await updateTrip(db, id, { startDate: '2026-05-02', endDate: '2026-05-04' });

    const after = await getDaysByTripId(db, id);
    expect(after.map((d) => d.date)).toEqual(['2026-05-02', '2026-05-03', '2026-05-04']);
    expect(after.find((d) => d.date === '2026-05-02')?.id).toBe(keptId);
    const ops = (await getOutboxEntries(db)).map((e) => `${e.entity}:${e.op}`);
    expect(ops).toEqual(['trips:update', 'trip_days:create', 'trip_days:delete']);
  });

  it('soft-deletes a trip with its days and queues a delete for each', async () => {
    const id = await createTrip(db, {
      name: 'Gone',
      startDate: '2026-05-01',
      endDate: '2026-05-02',
      primaryTimezone: 'Europe/Istanbul',
    });
    await markAllSynced(db);
    await deleteTrip(db, id);

    expect(await getAllTrips(db)).toHaveLength(0);
    const row = await db.getFirstAsync<{ deleted_at: string | null }>(
      'SELECT deleted_at FROM trips WHERE id = ?',
      id,
    );
    expect(row?.deleted_at).not.toBeNull();
    const deletes = (await getOutboxEntries(db)).filter((e) => e.op === 'delete');
    expect(deletes.map((e) => e.entity)).toEqual(['trip_days', 'trip_days', 'trips']);
  });
});

describe('selectPushBatch', () => {
  const entry = (overrides: Partial<OutboxEntry>): OutboxEntry => ({
    id: 'id',
    mutation_id: 'm',
    entity: 'trips',
    entity_id: 'a',
    op: 'update',
    patch: '{}',
    base_version: 0,
    base_snapshot: '{}',
    created_at: '2026-01-01T00:00:00.000Z',
    retry_count: 0,
    last_error: null,
    ...overrides,
  });

  it('takes one entry per entity, in queue order', () => {
    const batch = selectPushBatch(
      [
        entry({ id: '1', entity_id: 'a', op: 'create' }),
        entry({ id: '2', entity_id: 'a' }),
        entry({ id: '3', entity_id: 'b' }),
      ],
      10,
    );
    expect(batch.map((e) => e.id)).toEqual(['1', '3']);
  });

  it('holds back every entry of an entity that has a conflict', () => {
    const batch = selectPushBatch(
      [
        entry({ id: '1', entity_id: 'a', last_error: CONFLICT_MARKER }),
        entry({ id: '2', entity_id: 'a' }),
        entry({ id: '3', entity_id: 'b' }),
      ],
      10,
    );
    expect(batch.map((e) => e.id)).toEqual(['3']);
  });

  it('respects the batch limit', () => {
    const entries = ['a', 'b', 'c'].map((id) => entry({ id, entity_id: id }));
    expect(selectPushBatch(entries, 2)).toHaveLength(2);
  });
});

describe('pushOutbox', () => {
  it('does nothing and makes no request when the outbox is empty', async () => {
    const client = fakeClient();
    const result = await pushOutbox(db, client);
    expect(result.applied).toBe(0);
    expect(client.postAuth).not.toHaveBeenCalled();
  });

  it('removes applied entries, stores versions and rebases follow-up edits', async () => {
    const id = await createTrip(db, { name: 'A', primaryTimezone: 'Europe/Istanbul' });
    // Queued directly: models an edit made while the create is already on its way to the server
    // (coalescing would otherwise fold it into the create).
    await addToOutbox(db, {
      id: 'follow-up',
      mutation_id: 'follow-up-mutation',
      entity: 'trips',
      entity_id: id,
      op: 'update',
      patch: '{"name":"B"}',
      base_version: 0,
      base_snapshot: '{"name":"A"}',
      created_at: '2026-01-01T00:00:00.000Z',
    });
    const client = fakeClient();
    client.postAuth.mockResolvedValueOnce({ data: appliedFor(1, 1) });

    const first = await pushOutbox(db, client);

    // Only the create goes out first; the update waits for the version the create produces.
    expect(client.postAuth.mock.calls[0]?.[1].mutations).toHaveLength(1);
    expect(first.applied).toBe(1);
    expect(first.hasMore).toBe(true);
    const trip = await getTripById(db, id);
    expect(trip?.version).toBe(1);
    expect(trip?.server_seq).toBe(1);
    const remaining = await getOutboxEntries(db);
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.op).toBe('update');
    expect(remaining[0]?.base_version).toBe(1);
  });

  it('keeps entries untouched when the network is down', async () => {
    await createTrip(db, { name: 'A', primaryTimezone: 'Europe/Istanbul' });
    const client = fakeClient();
    client.postAuth.mockResolvedValueOnce(networkError);

    const result = await pushOutbox(db, client);

    expect(result.error?.status).toBe(0);
    const entries = await getOutboxEntries(db);
    expect(entries).toHaveLength(1);
    expect(entries[0]?.retry_count).toBe(0);
    expect(entries[0]?.last_error).toBeNull();
  });

  it('records a contested field as a conflict, shows the server copy and does not resend it', async () => {
    const id = await createTrip(db, { name: 'Mine', primaryTimezone: 'Europe/Istanbul' });
    const client = fakeClient();
    client.postAuth.mockResolvedValueOnce({ data: appliedFor(1, 1) });
    await pushOutbox(db, client);

    await updateTrip(db, id, { name: 'Local edit' });
    client.postAuth.mockResolvedValueOnce({
      data: {
        results: [
          {
            status: 'conflict',
            current: {
              id,
              version: 4,
              server_seq: 9,
              created_at: '2026-01-01T00:00:00.000Z',
              updated_at: '2026-01-02T00:00:00.000Z',
              deleted_at: null,
              name: 'Server edit',
              start_date: null,
              end_date: null,
              primary_timezone: 'Europe/Istanbul',
              cover_url: null,
            },
          },
        ],
      },
    });

    const conflicted = await pushOutbox(db, client);
    expect(conflicted.conflicts).toBe(1);
    expect((await getTripById(db, id))?.name).toBe('Server edit');
    expect((await getTripById(db, id))?.version).toBe(4);
    // Both sides now live in the conflicts table, so the queued mutation is gone.
    expect(await getOutboxEntries(db)).toHaveLength(0);
    const [conflict] = await getConflictsForEntity(db, 'trips', id);
    expect(conflict?.field_name).toBe('name');
    expect(conflict?.my_value).toBe(JSON.stringify('Local edit'));
    expect(conflict?.their_value).toBe(JSON.stringify('Server edit'));

    client.postAuth.mockClear();
    const again = await pushOutbox(db, client);
    expect(again.hasMore).toBe(false);
    expect(client.postAuth).not.toHaveBeenCalled();
  });

  it('drops rejected mutations and reports them', async () => {
    await createTrip(db, { name: 'A', primaryTimezone: 'Europe/Istanbul' });
    const client = fakeClient();
    client.postAuth.mockResolvedValueOnce({
      data: { results: [{ status: 'rejected', code: 'SYNC_MUTATION_INVALID', message: 'nope' }] },
    });

    const result = await pushOutbox(db, client);

    expect(result.rejected).toHaveLength(1);
    expect(result.rejected[0]?.code).toBe('SYNC_MUTATION_INVALID');
    expect(await getOutboxEntries(db)).toHaveLength(0);
  });

  it('treats a malformed server response as an error and keeps the outbox', async () => {
    await createTrip(db, { name: 'A', primaryTimezone: 'Europe/Istanbul' });
    const client = fakeClient();
    client.postAuth.mockResolvedValueOnce({ data: { results: [] } });

    const result = await pushOutbox(db, client);

    expect(result.error).not.toBeNull();
    expect(await getOutboxEntries(db)).toHaveLength(1);
  });
});

describe('pullChanges', () => {
  const tripRow = (
    id: string,
    overrides: Record<string, unknown> = {},
  ): Record<string, unknown> => ({
    id,
    version: 1,
    server_seq: 1,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    deleted_at: null,
    name: 'From server',
    start_date: null,
    end_date: null,
    primary_timezone: 'Europe/Istanbul',
    cover_url: null,
    ...overrides,
  });

  it('applies pages until hasMore is false and stores the cursor', async () => {
    const client = fakeClient();
    client.getAuth
      .mockResolvedValueOnce({
        data: {
          changes: [{ entity: 'trips', row: tripRow('t1'), serverSeq: 1 }],
          nextCursor: 1,
          hasMore: true,
        },
      })
      .mockResolvedValueOnce({
        data: {
          changes: [{ entity: 'trips', row: tripRow('t2', { server_seq: 2 }), serverSeq: 2 }],
          nextCursor: 2,
          hasMore: false,
        },
      });

    const result = await pullChanges(db, client);

    expect(result.pulled).toBe(2);
    expect(await getCursor(db)).toBe(2);
    expect(await getAllTrips(db)).toHaveLength(2);
    expect(await getMaxServerSeq(db)).toBe(2);
    expect(client.getAuth.mock.calls[1]?.[0]).toContain('cursor=1');
  });

  it('applies tombstones so deleted trips disappear', async () => {
    const client = fakeClient();
    client.getAuth.mockResolvedValueOnce({
      data: {
        changes: [{ entity: 'trips', row: tripRow('t1'), serverSeq: 1 }],
        nextCursor: 1,
        hasMore: false,
      },
    });
    await pullChanges(db, client);
    client.getAuth.mockResolvedValueOnce({
      data: {
        changes: [
          {
            entity: 'trips',
            row: tripRow('t1', {
              version: 2,
              server_seq: 2,
              deleted_at: '2026-01-02T00:00:00.000Z',
            }),
            serverSeq: 2,
          },
        ],
        nextCursor: 2,
        hasMore: false,
      },
    });
    await pullChanges(db, client);

    expect(await getAllTrips(db)).toHaveLength(0);
  });

  it('does not overwrite a row that has an unsent local edit', async () => {
    const id = await createTrip(db, { name: 'Local', primaryTimezone: 'Europe/Istanbul' });
    const client = fakeClient();
    client.getAuth.mockResolvedValueOnce({
      data: {
        changes: [{ entity: 'trips', row: tripRow(id, { name: 'Server' }), serverSeq: 5 }],
        nextCursor: 5,
        hasMore: false,
      },
    });

    await pullChanges(db, client);

    expect((await getTripById(db, id))?.name).toBe('Local');
    expect(await getCursor(db)).toBe(5);
  });

  it('keeps the cursor and the rows unchanged when a page is invalid', async () => {
    const client = fakeClient();
    client.getAuth.mockResolvedValueOnce({
      data: {
        changes: [
          { entity: 'trips', row: tripRow('ok'), serverSeq: 1 },
          { entity: 'trips', row: { id: 'bad' }, serverSeq: 2 },
        ],
        nextCursor: 2,
        hasMore: false,
      },
    });

    await expect(pullChanges(db, client)).rejects.toThrow();

    expect(await getCursor(db)).toBe(0);
    expect(await getAllTrips(db)).toHaveLength(0);
  });

  it('surfaces a network error without touching local data', async () => {
    const client = fakeClient();
    client.getAuth.mockResolvedValueOnce(networkError);
    const result = await pullChanges(db, client);
    expect(result.error?.status).toBe(0);
    expect(await getCursor(db)).toBe(0);
  });
});

describe('runSync', () => {
  it('pushes before it pulls and finishes a multi-round push', async () => {
    await createTrip(db, { name: 'A', primaryTimezone: 'Europe/Istanbul' });
    const client = fakeClient();
    const order: string[] = [];
    client.postAuth.mockImplementation(async () => {
      order.push('push');
      return { data: appliedFor(1, 1) };
    });
    client.getAuth.mockImplementation(async () => {
      order.push('pull');
      return { data: { changes: [], nextCursor: 0, hasMore: false } };
    });

    const result = await runSync(db, client);

    expect(order).toEqual(['push', 'pull']);
    expect(result.applied).toBe(1);
    expect(result.error).toBeNull();
    expect(await getOutboxEntries(db)).toHaveLength(0);
  });

  it('stops after a push error and does not pull', async () => {
    await createTrip(db, { name: 'A', primaryTimezone: 'Europe/Istanbul' });
    const client = fakeClient();
    client.postAuth.mockResolvedValue(networkError);

    const result = await runSync(db, client);

    expect(result.error?.status).toBe(0);
    expect(client.getAuth).not.toHaveBeenCalled();
    expect(await getOutboxEntries(db)).toHaveLength(1);
  });
});

describe('ensureDatabaseOwner', () => {
  it('keeps data for the same user and wipes it when another user signs in', async () => {
    await ensureDatabaseOwner(db, 'user-1');
    await createTrip(db, { name: 'Private', primaryTimezone: 'Europe/Istanbul' });

    await ensureDatabaseOwner(db, 'user-1');
    expect(await getAllTrips(db)).toHaveLength(1);

    await ensureDatabaseOwner(db, 'user-2');
    expect(await getAllTrips(db)).toHaveLength(0);
    expect(await getOutboxEntries(db)).toHaveLength(0);
    expect(await getCursor(db)).toBe(0);
  });
});
