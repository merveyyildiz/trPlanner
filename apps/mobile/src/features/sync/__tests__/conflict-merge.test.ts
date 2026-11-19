import type { SQLiteDatabase } from 'expo-sqlite';

import type { apiClient } from '@/api/client';
import { initializeDatabase } from '@/features/data/schema';
import { getOutboxEntries } from '@/features/trips/outbox-repository';
import { createTrip, deleteTrip, updateTrip } from '@/features/trips/trip-operations';
import { getTripById } from '@/features/trips/trip-repository';
import { CONFLICT_MARKER } from '@/features/trips/trip-types';
import { createTestDb } from '@/test-utils/sqlite-test-db';

import { getAllConflicts, getConflictsForEntity } from '../conflict-repository';
import { RECORD_RESOLUTION_KEY, resolveConflict } from '../conflict-resolver';
import { pushOutbox, runSync } from '../sync-engine';

jest.mock('expo-crypto', () => ({
  randomUUID: (): string => require('node:crypto').randomUUID(),
}));

type FakeClient = { postAuth: jest.Mock; getAuth: jest.Mock };

function fakeClient(): FakeClient & typeof apiClient {
  const client = { postAuth: jest.fn(), getAuth: jest.fn(), post: jest.fn(), get: jest.fn() };
  return client as unknown as FakeClient & typeof apiClient;
}

let db: SQLiteDatabase;

beforeEach(async () => {
  db = createTestDb();
  await initializeDatabase(db);
});

function serverTrip(id: string, overrides: Record<string, unknown>): Record<string, unknown> {
  return {
    id,
    version: 4,
    server_seq: 9,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-02T00:00:00.000Z',
    deleted_at: null,
    name: 'Mine',
    start_date: null,
    end_date: null,
    primary_timezone: 'Europe/Istanbul',
    cover_url: null,
    ...overrides,
  };
}

// Creates a trip that the fake server has accepted at version 1, so later edits are updates.
async function syncedTrip(client: FakeClient): Promise<string> {
  const id = await createTrip(db, { name: 'Mine', primaryTimezone: 'Europe/Istanbul' });
  client.postAuth.mockResolvedValueOnce({
    data: { results: [{ status: 'applied', version: 1, serverSeq: 1 }] },
  });
  await pushOutbox(db, client);
  return id;
}

const conflictResult = (current: Record<string, unknown>): { data: unknown } => ({
  data: { results: [{ status: 'conflict', current }] },
});

describe('3-way merge on push conflict', () => {
  it('rebases silently when the server changed a different field', async () => {
    const client = fakeClient();
    const id = await syncedTrip(client);
    await updateTrip(db, id, { name: 'Local name' });

    client.postAuth.mockResolvedValueOnce(
      conflictResult(serverTrip(id, { name: 'Mine', cover_url: 'https://x.test/a.jpg' })),
    );
    const [before] = await getOutboxEntries(db);
    const result = await pushOutbox(db, client);

    expect(result.rebased).toBe(1);
    expect(result.conflicts).toBe(0);
    expect(await getAllConflicts(db)).toHaveLength(0);
    const [entry] = await getOutboxEntries(db);
    expect(entry?.base_version).toBe(4);
    expect(entry?.mutation_id).not.toBe(before?.mutation_id);
    expect(JSON.parse(entry?.patch ?? '{}')).toEqual({ name: 'Local name' });
    // The local row carries the server's other change plus my edit.
    const trip = await getTripById(db, id);
    expect(trip?.name).toBe('Local name');
    expect(trip?.cover_url).toBe('https://x.test/a.jpg');
    expect(trip?.version).toBe(4);
  });

  it('accepts the shared value without asking when both sides made the same edit', async () => {
    const client = fakeClient();
    const id = await syncedTrip(client);
    await updateTrip(db, id, { name: 'Same' });

    client.postAuth.mockResolvedValueOnce(conflictResult(serverTrip(id, { name: 'Same' })));
    const result = await pushOutbox(db, client);

    expect(result.rebased).toBe(1);
    expect(await getOutboxEntries(db)).toHaveLength(0);
    expect(await getAllConflicts(db)).toHaveLength(0);
  });

  it('keeps uncontested edits queued while a contested field becomes a conflict', async () => {
    const client = fakeClient();
    const id = await syncedTrip(client);
    await updateTrip(db, id, { name: 'Local name', coverUrl: 'https://x.test/mine.jpg' });

    client.postAuth.mockResolvedValueOnce(conflictResult(serverTrip(id, { name: 'Server name' })));
    const result = await pushOutbox(db, client);

    expect(result.conflicts).toBe(1);
    const conflicts = await getConflictsForEntity(db, 'trips', id);
    expect(conflicts.map((c) => c.field_name)).toEqual(['name']);
    const [entry] = await getOutboxEntries(db);
    expect(JSON.parse(entry?.patch ?? '{}')).toEqual({ cover_url: 'https://x.test/mine.jpg' });
    expect(entry?.base_version).toBe(4);
    const trip = await getTripById(db, id);
    expect(trip?.name).toBe('Server name');
    expect(trip?.cover_url).toBe('https://x.test/mine.jpg');
  });

  it('records a delete-vs-edit conflict when the server deleted what I edited', async () => {
    const client = fakeClient();
    const id = await syncedTrip(client);
    await updateTrip(db, id, { name: 'Local name' });

    client.postAuth.mockResolvedValueOnce(
      conflictResult(serverTrip(id, { deleted_at: '2026-01-03T00:00:00.000Z' })),
    );
    await pushOutbox(db, client);

    const [conflict] = await getConflictsForEntity(db, 'trips', id);
    expect(conflict?.conflict_type).toBe('delete_vs_edit');
    expect(conflict?.field_name).toBeNull();
    expect(await getOutboxEntries(db)).toHaveLength(0);
  });

  it('records an edit-vs-delete conflict when I deleted what the server edited', async () => {
    const client = fakeClient();
    const id = await syncedTrip(client);
    await deleteTrip(db, id);

    client.postAuth.mockResolvedValueOnce(conflictResult(serverTrip(id, { name: 'Edited there' })));
    await pushOutbox(db, client);

    const [conflict] = await getConflictsForEntity(db, 'trips', id);
    expect(conflict?.conflict_type).toBe('edit_vs_delete');
    // The server copy is shown again until the user decides.
    expect((await getTripById(db, id))?.name).toBe('Edited there');
  });

  it('parks the entry with the conflict marker once the rebase budget is spent', async () => {
    const client = fakeClient();
    const id = await syncedTrip(client);
    await updateTrip(db, id, { name: 'Local name' });

    let version = 3;
    client.postAuth.mockImplementation(() => {
      version += 1;
      // Always a non-overlapping change, so every round wants to rebase.
      return Promise.resolve(
        conflictResult(serverTrip(id, { name: 'Mine', version, cover_url: `c-${version}` })),
      );
    });
    client.getAuth.mockResolvedValue({ data: { changes: [], nextCursor: 0, hasMore: false } });

    await runSync(db, client);

    expect(client.postAuth).toHaveBeenCalledTimes(5);
    const [entry] = await getOutboxEntries(db);
    expect(entry?.last_error).toBe(CONFLICT_MARKER);
  });
});

describe('resolveConflict', () => {
  async function conflictedTrip(client: FakeClient): Promise<string> {
    const id = await syncedTrip(client);
    await updateTrip(db, id, { name: 'Local name' });
    client.postAuth.mockResolvedValueOnce(conflictResult(serverTrip(id, { name: 'Server name' })));
    await pushOutbox(db, client);
    return id;
  }

  it('queues the user’s value and clears the conflict when "mine" is chosen', async () => {
    const client = fakeClient();
    const id = await conflictedTrip(client);

    await resolveConflict(db, 'trips', id, { name: 'mine' });

    expect(await getConflictsForEntity(db, 'trips', id)).toHaveLength(0);
    expect((await getTripById(db, id))?.name).toBe('Local name');
    const [entry] = await getOutboxEntries(db);
    expect(entry?.op).toBe('update');
    expect(entry?.base_version).toBe(4);
    expect(JSON.parse(entry?.patch ?? '{}')).toEqual({ name: 'Local name' });
    expect(JSON.parse(entry?.base_snapshot ?? '{}')).toEqual({ name: 'Server name' });
  });

  it('queues nothing when "theirs" is chosen', async () => {
    const client = fakeClient();
    const id = await conflictedTrip(client);

    await resolveConflict(db, 'trips', id, { name: 'theirs' });

    expect(await getConflictsForEntity(db, 'trips', id)).toHaveLength(0);
    expect((await getTripById(db, id))?.name).toBe('Server name');
    expect(await getOutboxEntries(db)).toHaveLength(0);
  });

  it('restores a remotely deleted record as a new copy with my edits', async () => {
    const client = fakeClient();
    const id = await syncedTrip(client);
    await updateTrip(db, id, { name: 'Local name' });
    client.postAuth.mockResolvedValueOnce(
      conflictResult(serverTrip(id, { deleted_at: '2026-01-03T00:00:00.000Z' })),
    );
    await pushOutbox(db, client);

    await resolveConflict(db, 'trips', id, { [RECORD_RESOLUTION_KEY]: 'mine' });

    const [entry] = await getOutboxEntries(db);
    expect(entry?.op).toBe('create');
    expect(entry?.entity_id).not.toBe(id);
    expect(JSON.parse(entry?.patch ?? '{}')).toMatchObject({ name: 'Local name' });
    expect(await getConflictsForEntity(db, 'trips', id)).toHaveLength(0);
  });

  it('accepts a remote deletion without queueing anything', async () => {
    const client = fakeClient();
    const id = await syncedTrip(client);
    await updateTrip(db, id, { name: 'Local name' });
    client.postAuth.mockResolvedValueOnce(
      conflictResult(serverTrip(id, { deleted_at: '2026-01-03T00:00:00.000Z' })),
    );
    await pushOutbox(db, client);

    await resolveConflict(db, 'trips', id, { [RECORD_RESOLUTION_KEY]: 'theirs' });

    expect(await getOutboxEntries(db)).toHaveLength(0);
    expect(await getConflictsForEntity(db, 'trips', id)).toHaveLength(0);
  });

  it('queues a delete when I insist on deleting a record edited elsewhere', async () => {
    const client = fakeClient();
    const id = await syncedTrip(client);
    await deleteTrip(db, id);
    client.postAuth.mockResolvedValueOnce(conflictResult(serverTrip(id, { name: 'Edited there' })));
    await pushOutbox(db, client);

    await resolveConflict(db, 'trips', id, { [RECORD_RESOLUTION_KEY]: 'mine' });

    const [entry] = await getOutboxEntries(db);
    expect(entry?.op).toBe('delete');
    expect(entry?.base_version).toBe(4);
  });
});
