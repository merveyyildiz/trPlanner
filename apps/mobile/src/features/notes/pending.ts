import type { SQLiteDatabase } from 'expo-sqlite';

import { useDbQuery } from '@/features/data/use-db-query';
import { CONFLICT_MARKER } from '@/features/trips/trip-types';

/** Ids of notes with an unsent local change (conflicted entries are shown by the conflict UI). */
export async function getPendingNoteIds(db: SQLiteDatabase): Promise<Set<string>> {
  const rows = await db.getAllAsync<{ entity_id: string }>(
    `SELECT DISTINCT entity_id FROM outbox
     WHERE entity = 'notes' AND (last_error IS NULL OR last_error != ?)`,
    CONFLICT_MARKER,
  );
  return new Set(rows.map((row) => row.entity_id));
}

export function usePendingNoteIds(): ReadonlySet<string> {
  const query = useDbQuery(getPendingNoteIds, []);
  return query.data ?? EMPTY;
}

const EMPTY: ReadonlySet<string> = new Set();
