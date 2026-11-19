import type { SQLiteDatabase } from 'expo-sqlite';

import type { ConflictEntry } from '@/features/trips/trip-types';

// Replaces an earlier unresolved conflict on the same field (unique index) so repeated syncs do
// not stack duplicates; delete-type conflicts (field_name NULL) are inserted as-is.
export async function insertConflict(db: SQLiteDatabase, conflict: ConflictEntry): Promise<void> {
  await db.runAsync(
    `INSERT OR REPLACE INTO conflicts
       (id, entity, entity_id, conflict_type, field_name, my_value, their_value, base_value, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    conflict.id,
    conflict.entity,
    conflict.entity_id,
    conflict.conflict_type,
    conflict.field_name,
    conflict.my_value,
    conflict.their_value,
    conflict.base_value,
    conflict.created_at,
  );
}

export function getConflictsForEntity(
  db: SQLiteDatabase,
  entity: string,
  entityId: string,
): Promise<ConflictEntry[]> {
  return db.getAllAsync<ConflictEntry>(
    'SELECT * FROM conflicts WHERE entity = ? AND entity_id = ? ORDER BY rowid ASC',
    entity,
    entityId,
  );
}

export function getAllConflicts(db: SQLiteDatabase): Promise<ConflictEntry[]> {
  return db.getAllAsync<ConflictEntry>('SELECT * FROM conflicts ORDER BY rowid ASC');
}

export async function getConflictCount(db: SQLiteDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM conflicts');
  return row?.count ?? 0;
}

export async function removeConflictsForEntity(
  db: SQLiteDatabase,
  entity: string,
  entityId: string,
): Promise<void> {
  await db.runAsync('DELETE FROM conflicts WHERE entity = ? AND entity_id = ?', entity, entityId);
}

export async function removeAllConflicts(db: SQLiteDatabase): Promise<void> {
  await db.runAsync('DELETE FROM conflicts');
}
