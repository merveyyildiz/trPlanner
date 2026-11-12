import type { SQLiteDatabase } from 'expo-sqlite';

import { CONFLICT_MARKER, type NewOutboxEntry, type OutboxEntry } from './trip-types';

export async function addToOutbox(db: SQLiteDatabase, entry: NewOutboxEntry): Promise<void> {
  await db.runAsync(
    `INSERT INTO outbox
       (id, mutation_id, entity, entity_id, op, patch, base_version, base_snapshot, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    entry.id,
    entry.mutation_id,
    entry.entity,
    entry.entity_id,
    entry.op,
    entry.patch,
    entry.base_version,
    entry.base_snapshot,
    entry.created_at,
  );
}

// rowid reflects insertion order, which is what parent-before-child ordering needs; created_at
// can tie when several entries are queued in one transaction.
export function getOutboxEntries(db: SQLiteDatabase, limit?: number): Promise<OutboxEntry[]> {
  if (limit === undefined) {
    return db.getAllAsync<OutboxEntry>('SELECT * FROM outbox ORDER BY rowid ASC');
  }
  return db.getAllAsync<OutboxEntry>('SELECT * FROM outbox ORDER BY rowid ASC LIMIT ?', limit);
}

export async function removeFromOutbox(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync('DELETE FROM outbox WHERE id = ?', id);
}

export async function updateOutboxError(
  db: SQLiteDatabase,
  id: string,
  error: string,
  retryCount: number,
): Promise<void> {
  await db.runAsync(
    'UPDATE outbox SET last_error = ?, retry_count = ? WHERE id = ?',
    error,
    retryCount,
    id,
  );
}

/** Entries that are waiting to be pushed or retried; conflicts are counted separately. */
export async function getOutboxCount(db: SQLiteDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM outbox');
  return row?.count ?? 0;
}

export async function getConflictCount(db: SQLiteDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ count: number }>(
    'SELECT COUNT(*) AS count FROM outbox WHERE last_error = ?',
    CONFLICT_MARKER,
  );
  return row?.count ?? 0;
}

export async function clearOutbox(db: SQLiteDatabase): Promise<void> {
  await db.runAsync('DELETE FROM outbox');
}

/** After an entity's mutation is applied, queued follow-ups must be based on the new version. */
export async function rebaseOutboxForEntity(
  db: SQLiteDatabase,
  entity: string,
  entityId: string,
  afterEntryId: string,
  newVersion: number,
): Promise<void> {
  await db.runAsync(
    `UPDATE outbox SET base_version = ?
     WHERE entity = ? AND entity_id = ? AND id != ?
       AND rowid > (SELECT rowid FROM outbox WHERE id = ?)`,
    newVersion,
    entity,
    entityId,
    afterEntryId,
    afterEntryId,
  );
}

export async function hasPendingOutboxForEntity(
  db: SQLiteDatabase,
  entity: string,
  entityId: string,
): Promise<boolean> {
  const row = await db.getFirstAsync<{ found: number }>(
    `SELECT 1 AS found FROM outbox
     WHERE entity = ? AND entity_id = ? AND (last_error IS NULL OR last_error != ?) LIMIT 1`,
    entity,
    entityId,
    CONFLICT_MARKER,
  );
  return row !== null;
}
