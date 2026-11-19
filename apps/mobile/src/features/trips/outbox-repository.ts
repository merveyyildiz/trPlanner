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

function parseRecord(json: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(json);
  return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : {};
}

/**
 * Adds an entry, folding it into the last still-unsent entry for the same record when possible,
 * so the server sees one mutation instead of a chain. Entries marked as conflicts are never
 * folded into. A folded entry takes the new mutation_id: its content changed, and an old id the
 * server may already have answered would replay a stale result.
 */
export async function coalesceOutboxEntry(
  db: SQLiteDatabase,
  entry: NewOutboxEntry,
): Promise<void> {
  const last = await db.getFirstAsync<OutboxEntry>(
    'SELECT * FROM outbox WHERE entity = ? AND entity_id = ? ORDER BY rowid DESC LIMIT 1',
    entry.entity,
    entry.entity_id,
  );
  if (last === null || last.last_error === CONFLICT_MARKER) {
    await addToOutbox(db, entry);
    return;
  }

  if (last.op === 'create' && entry.op === 'delete') {
    // The record never reached the server, so there is nothing to tell it.
    await removeFromOutbox(db, last.id);
    return;
  }

  if (last.op === 'create' && entry.op === 'update') {
    const patch = { ...parseRecord(last.patch), ...parseRecord(entry.patch) };
    await db.runAsync(
      'UPDATE outbox SET patch = ?, mutation_id = ? WHERE id = ?',
      JSON.stringify(patch),
      entry.mutation_id,
      last.id,
    );
    return;
  }

  if (last.op === 'update' && entry.op === 'update') {
    const patch = { ...parseRecord(last.patch), ...parseRecord(entry.patch) };
    // Earliest snapshot wins per field: it is the value the server last agreed on.
    const snapshot = { ...parseRecord(entry.base_snapshot), ...parseRecord(last.base_snapshot) };
    await db.runAsync(
      'UPDATE outbox SET patch = ?, base_snapshot = ?, mutation_id = ? WHERE id = ?',
      JSON.stringify(patch),
      JSON.stringify(snapshot),
      entry.mutation_id,
      last.id,
    );
    return;
  }

  if (last.op === 'update' && entry.op === 'delete') {
    await db.runAsync(
      "UPDATE outbox SET op = 'delete', patch = ?, mutation_id = ? WHERE id = ?",
      entry.patch,
      entry.mutation_id,
      last.id,
    );
    return;
  }

  await addToOutbox(db, entry);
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

/**
 * Re-bases a queued entry onto a newer server version after a merge. It gets a fresh mutation_id:
 * the server has already stored a `conflict` answer for the old one and would replay it.
 */
export async function rewriteOutboxEntry(
  db: SQLiteDatabase,
  id: string,
  next: {
    mutationId: string;
    patch: Record<string, unknown>;
    baseVersion: number;
    baseSnapshot: Record<string, unknown>;
  },
): Promise<void> {
  await db.runAsync(
    `UPDATE outbox
     SET mutation_id = ?, patch = ?, base_version = ?, base_snapshot = ?, last_error = NULL
     WHERE id = ?`,
    next.mutationId,
    JSON.stringify(next.patch),
    next.baseVersion,
    JSON.stringify(next.baseSnapshot),
    id,
  );
}

/** Entries that are waiting to be pushed or retried; conflicts are counted separately. */
export async function getOutboxCount(db: SQLiteDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM outbox');
  return row?.count ?? 0;
}

export async function getParkedConflictCount(db: SQLiteDatabase): Promise<number> {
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
