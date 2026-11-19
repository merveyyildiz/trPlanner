import type { SQLiteDatabase } from 'expo-sqlite';

import { initializeDatabase } from '@/features/data/schema';
import { coalesceOutboxEntry, getOutboxEntries } from '@/features/trips/outbox-repository';
import { CONFLICT_MARKER, type NewOutboxEntry, type OutboxOp } from '@/features/trips/trip-types';
import { createTestDb } from '@/test-utils/sqlite-test-db';

let db: SQLiteDatabase;
let counter = 0;

beforeEach(async () => {
  db = createTestDb();
  await initializeDatabase(db);
  counter = 0;
});

function entry(
  op: OutboxOp,
  patch: Record<string, unknown>,
  overrides: Partial<NewOutboxEntry> = {},
): NewOutboxEntry {
  counter += 1;
  return {
    id: `id-${counter}`,
    mutation_id: `mut-${counter}`,
    entity: 'trips',
    entity_id: 'trip-1',
    op,
    patch: JSON.stringify(patch),
    base_version: 0,
    base_snapshot: '{}',
    created_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('coalesceOutboxEntry', () => {
  it('inserts normally when nothing is queued for the record', async () => {
    await coalesceOutboxEntry(db, entry('update', { name: 'A' }));
    const rows = await getOutboxEntries(db);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.op).toBe('update');
  });

  it('does not mix different records', async () => {
    await coalesceOutboxEntry(db, entry('update', { name: 'A' }));
    await coalesceOutboxEntry(db, entry('update', { name: 'B' }, { entity_id: 'trip-2' }));
    expect(await getOutboxEntries(db)).toHaveLength(2);
  });

  it('folds an update into a pending create and keeps it a create', async () => {
    await coalesceOutboxEntry(db, entry('create', { name: 'A', cover_url: null }));
    await coalesceOutboxEntry(
      db,
      entry('update', { name: 'B' }, { base_version: 0, base_snapshot: '{"name":"A"}' }),
    );
    const rows = await getOutboxEntries(db);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.op).toBe('create');
    expect(JSON.parse(rows[0]?.patch ?? '{}')).toEqual({ name: 'B', cover_url: null });
    expect(rows[0]?.base_snapshot).toBe('{}');
    expect(rows[0]?.mutation_id).toBe('mut-2');
  });

  it('merges consecutive updates and keeps the earliest base version and snapshot', async () => {
    await coalesceOutboxEntry(
      db,
      entry('update', { name: 'B' }, { base_version: 3, base_snapshot: '{"name":"A"}' }),
    );
    await coalesceOutboxEntry(
      db,
      entry(
        'update',
        { name: 'C', cover_url: 'x' },
        { base_version: 3, base_snapshot: '{"name":"B","cover_url":null}' },
      ),
    );
    const rows = await getOutboxEntries(db);
    expect(rows).toHaveLength(1);
    expect(JSON.parse(rows[0]?.patch ?? '{}')).toEqual({ name: 'C', cover_url: 'x' });
    expect(JSON.parse(rows[0]?.base_snapshot ?? '{}')).toEqual({ name: 'A', cover_url: null });
    expect(rows[0]?.base_version).toBe(3);
  });

  it('replaces a pending update with a delete, keeping the earliest base', async () => {
    await coalesceOutboxEntry(
      db,
      entry('update', { name: 'B' }, { base_version: 2, base_snapshot: '{"name":"A"}' }),
    );
    await coalesceOutboxEntry(db, entry('delete', {}, { base_version: 2 }));
    const rows = await getOutboxEntries(db);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.op).toBe('delete');
    expect(rows[0]?.patch).toBe('{}');
    expect(rows[0]?.base_version).toBe(2);
    expect(rows[0]?.base_snapshot).toBe('{"name":"A"}');
  });

  it('removes both entries when a pending create is deleted', async () => {
    await coalesceOutboxEntry(db, entry('create', { name: 'A' }));
    await coalesceOutboxEntry(db, entry('delete', {}));
    expect(await getOutboxEntries(db)).toHaveLength(0);
  });

  it('does not fold into an entry marked as a conflict', async () => {
    await coalesceOutboxEntry(db, entry('update', { name: 'B' }, { base_version: 1 }));
    await db.runAsync('UPDATE outbox SET last_error = ?', CONFLICT_MARKER);
    await coalesceOutboxEntry(db, entry('update', { name: 'C' }, { base_version: 1 }));
    expect(await getOutboxEntries(db)).toHaveLength(2);
  });

  it('inserts normally after a pending delete', async () => {
    await coalesceOutboxEntry(db, entry('delete', {}, { base_version: 1 }));
    await coalesceOutboxEntry(db, entry('update', { name: 'C' }, { base_version: 1 }));
    expect(await getOutboxEntries(db)).toHaveLength(2);
  });
});
