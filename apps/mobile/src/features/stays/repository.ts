import type { SQLiteDatabase } from 'expo-sqlite';

import { SYNC_COLUMNS, upsertSql, valuesOf } from '@/features/data/sql';

import type { Stay } from './types';

export const STAY_COLUMNS = [
  'trip_id',
  'name',
  'address',
  'timezone',
  'check_in_date',
  'check_in_time',
  'check_out_date',
  'check_out_time',
  'booking_ref',
  'booking_url',
  'cost_minor',
  'cost_currency',
  ...SYNC_COLUMNS,
] as const;

const UPSERT_STAY = upsertSql('stays', STAY_COLUMNS);

// ---- reads (live rows only) -------------------------------------------------------------

/** A trip's stays in check-in order; `id` breaks ties so every device agrees. */
export function getStaysByTripId(db: SQLiteDatabase, tripId: string): Promise<Stay[]> {
  return db.getAllAsync<Stay>(
    `SELECT * FROM stays WHERE trip_id = ? AND deleted_at IS NULL
     ORDER BY check_in_date ASC, id ASC`,
    tripId,
  );
}

export function getStayById(db: SQLiteDatabase, id: string): Promise<Stay | null> {
  return db.getFirstAsync<Stay>('SELECT * FROM stays WHERE id = ? AND deleted_at IS NULL', id);
}

// ---- writes (callers own the transaction) -----------------------------------------------

export async function upsertStay(db: SQLiteDatabase, stay: Stay): Promise<void> {
  await db.runAsync(UPSERT_STAY, valuesOf(stay, STAY_COLUMNS));
}

export async function softDeleteStay(db: SQLiteDatabase, id: string, now: string): Promise<void> {
  await db.runAsync(
    'UPDATE stays SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL',
    now,
    now,
    id,
  );
}
