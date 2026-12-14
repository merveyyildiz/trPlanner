import type { SQLiteDatabase } from 'expo-sqlite';

import { targetColumns, type DocumentRow, type DocumentTarget } from './types';

// What a reader may see (ADR 0024): the document is live, its trip is live and its link target
// (if any) is live. Deleting a record hides its documents at once through this join; the sweep
// then removes their files.
const VISIBLE = `
  SELECT d.* FROM documents d
   WHERE d.deleted_at IS NULL
     AND EXISTS (SELECT 1 FROM trips t WHERE t.id = d.trip_id AND t.deleted_at IS NULL)
     AND (d.item_id IS NULL
          OR EXISTS (SELECT 1 FROM itinerary_items i WHERE i.id = d.item_id AND i.deleted_at IS NULL))
     AND (d.stay_id IS NULL
          OR EXISTS (SELECT 1 FROM stays s WHERE s.id = d.stay_id AND s.deleted_at IS NULL))`;

const ORDER = 'ORDER BY created_at DESC, id ASC';

export function getDocumentsForTrip(db: SQLiteDatabase, tripId: string): Promise<DocumentRow[]> {
  return db.getAllAsync<DocumentRow>(
    `SELECT * FROM (${VISIBLE}) WHERE trip_id = ? ${ORDER}`,
    tripId,
  );
}

export function getDocumentsForTarget(
  db: SQLiteDatabase,
  target: DocumentTarget,
): Promise<DocumentRow[]> {
  const column = target.kind === 'item' ? 'item_id' : 'stay_id';
  const id = target.kind === 'item' ? target.itemId : target.stayId;
  // `column` comes from the two literals above, never from input.
  return db.getAllAsync<DocumentRow>(`SELECT * FROM (${VISIBLE}) WHERE ${column} = ? ${ORDER}`, id);
}

export function getVisibleDocumentById(
  db: SQLiteDatabase,
  id: string,
): Promise<DocumentRow | null> {
  return db.getFirstAsync<DocumentRow>(`SELECT * FROM (${VISIBLE}) WHERE id = ?`, id);
}

export interface TripDocumentUsage {
  count: number;
  bytes: number;
}

/** Live documents of a trip and their total size (the 50 MB cap counts these). */
export async function getTripDocumentUsage(
  db: SQLiteDatabase,
  tripId: string,
): Promise<TripDocumentUsage> {
  const row = await db.getFirstAsync<{ count: number; bytes: number }>(
    `SELECT COUNT(*) AS count, COALESCE(SUM(size_bytes), 0) AS bytes
       FROM (${VISIBLE}) WHERE trip_id = ?`,
    tripId,
  );
  return { count: row?.count ?? 0, bytes: row?.bytes ?? 0 };
}

export async function countDocumentsForTarget(
  db: SQLiteDatabase,
  target: DocumentTarget,
): Promise<number> {
  const column = target.kind === 'item' ? 'item_id' : 'stay_id';
  const id = target.kind === 'item' ? target.itemId : target.stayId;
  const row = await db.getFirstAsync<{ count: number }>(
    `SELECT COUNT(*) AS count FROM (${VISIBLE}) WHERE ${column} = ?`,
    id,
  );
  return row?.count ?? 0;
}

export async function insertDocument(db: SQLiteDatabase, doc: DocumentRow): Promise<void> {
  await db.runAsync(
    `INSERT INTO documents
       (id, trip_id, item_id, stay_id, display_name, file_name, mime_type, size_bytes, created_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
    doc.id,
    doc.trip_id,
    doc.item_id,
    doc.stay_id,
    doc.display_name,
    doc.file_name,
    doc.mime_type,
    doc.size_bytes,
    doc.created_at,
  );
}

export async function updateDocumentDetails(
  db: SQLiteDatabase,
  id: string,
  displayName: string,
  link: DocumentTarget | null,
): Promise<void> {
  const columns = targetColumns(link);
  await db.runAsync(
    'UPDATE documents SET display_name = ?, item_id = ?, stay_id = ? WHERE id = ?',
    displayName,
    columns.item_id,
    columns.stay_id,
    id,
  );
}

export async function markDocumentDeleted(
  db: SQLiteDatabase,
  id: string,
  now: string,
): Promise<void> {
  await db.runAsync(
    'UPDATE documents SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL',
    now,
    id,
  );
}

/** Makes the documents of a record trip-level documents ("Belgeleri koru ve sil"). */
export async function unlinkDocumentsOf(db: SQLiteDatabase, target: DocumentTarget): Promise<void> {
  const column = target.kind === 'item' ? 'item_id' : 'stay_id';
  const id = target.kind === 'item' ? target.itemId : target.stayId;
  // `column` comes from the two literals above, never from input.
  await db.runAsync(
    `UPDATE documents SET ${column} = NULL WHERE ${column} = ? AND deleted_at IS NULL`,
    id,
  );
}

// ---- sweep reads/writes (all rows, visible or not) ------------------------------------------

/** Marks every live document whose trip is gone (deleted here or by a pull): the whole trip left. */
export async function markDocumentsOfDeletedTrips(db: SQLiteDatabase, now: string): Promise<void> {
  await db.runAsync(
    `UPDATE documents SET deleted_at = ?
      WHERE deleted_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM trips t WHERE t.id = documents.trip_id AND t.deleted_at IS NULL)`,
    now,
  );
}

/**
 * A record deleted by a pull (another device) never told the user about the documents on THIS
 * phone, so they are not erased: they become trip documents. A delete made here marks its
 * documents deleted in the same transaction (`deleteDocumentsOfTarget`), so it never reaches this.
 */
export async function unlinkDocumentsOfDeletedRecords(db: SQLiteDatabase): Promise<void> {
  await db.runAsync(
    `UPDATE documents SET item_id = NULL
      WHERE deleted_at IS NULL AND item_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM itinerary_items i WHERE i.id = documents.item_id AND i.deleted_at IS NULL)`,
  );
  await db.runAsync(
    `UPDATE documents SET stay_id = NULL
      WHERE deleted_at IS NULL AND stay_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM stays s WHERE s.id = documents.stay_id AND s.deleted_at IS NULL)`,
  );
}

/** A delete made on this phone, after the dialog named the documents: they go with the record. */
export async function markDocumentsOfTargetDeleted(
  db: SQLiteDatabase,
  target: DocumentTarget,
  now: string,
): Promise<void> {
  const column = target.kind === 'item' ? 'item_id' : 'stay_id';
  const id = target.kind === 'item' ? target.itemId : target.stayId;
  // `column` comes from the two literals above, never from input.
  await db.runAsync(
    `UPDATE documents SET deleted_at = ? WHERE ${column} = ? AND deleted_at IS NULL`,
    now,
    id,
  );
}

export function getDeletedDocuments(
  db: SQLiteDatabase,
): Promise<{ id: string; file_name: string }[]> {
  return db.getAllAsync<{ id: string; file_name: string }>(
    'SELECT id, file_name FROM documents WHERE deleted_at IS NOT NULL',
  );
}

export async function deleteDocumentRow(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync('DELETE FROM documents WHERE id = ?', id);
}

export async function getAllDocumentFileNames(db: SQLiteDatabase): Promise<Set<string>> {
  const rows = await db.getAllAsync<{ file_name: string }>('SELECT file_name FROM documents');
  return new Set(rows.map((row) => row.file_name));
}
