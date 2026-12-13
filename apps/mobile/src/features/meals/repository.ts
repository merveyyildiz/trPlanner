import type { SQLiteDatabase } from 'expo-sqlite';

import { SYNC_COLUMNS, upsertSql, valuesOf } from '@/features/data/sql';

import type { MealDetail } from './types';

export const MEAL_DETAIL_COLUMNS = [
  'trip_id',
  'meal_type',
  'party_size',
  'website',
  ...SYNC_COLUMNS,
] as const;

const UPSERT_MEAL = upsertSql('meal_details', MEAL_DETAIL_COLUMNS);

// A detail is ACTIVE only while its item is live AND still of kind `meal`: the server does not
// tombstone a detail when the item's kind changes, and a detail can arrive before its item.
const ACTIVE = `m.deleted_at IS NULL AND i.deleted_at IS NULL AND i.kind = 'meal'`;

// ---- reads ------------------------------------------------------------------------------

export function getActiveMealDetail(
  db: SQLiteDatabase,
  itemId: string,
): Promise<MealDetail | null> {
  return db.getFirstAsync<MealDetail>(
    `SELECT m.* FROM meal_details m JOIN itinerary_items i ON i.id = m.id
     WHERE m.id = ? AND ${ACTIVE}`,
    itemId,
  );
}

/** The details of one day's items, for row labels (one query instead of one per row). */
export function getActiveMealDetailsByDayId(
  db: SQLiteDatabase,
  dayId: string,
): Promise<MealDetail[]> {
  return db.getAllAsync<MealDetail>(
    `SELECT m.* FROM meal_details m JOIN itinerary_items i ON i.id = m.id
     WHERE i.day_id = ? AND ${ACTIVE}`,
    dayId,
  );
}

export function getActiveMealDetailsByTripId(
  db: SQLiteDatabase,
  tripId: string,
): Promise<MealDetail[]> {
  return db.getAllAsync<MealDetail>(
    `SELECT m.* FROM meal_details m JOIN itinerary_items i ON i.id = m.id
     WHERE m.trip_id = ? AND ${ACTIVE}`,
    tripId,
  );
}

export function getLiveMealRow(db: SQLiteDatabase, id: string): Promise<MealDetail | null> {
  return db.getFirstAsync<MealDetail>(
    'SELECT * FROM meal_details WHERE id = ? AND deleted_at IS NULL',
    id,
  );
}

// ---- writes (callers own the transaction) -----------------------------------------------

export async function upsertMealDetail(db: SQLiteDatabase, row: MealDetail): Promise<void> {
  await db.runAsync(UPSERT_MEAL, valuesOf(row, MEAL_DETAIL_COLUMNS));
}

/** Clears a local-only tombstone (the server copy was never deleted). */
export async function reviveMealDetail(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync(
    'UPDATE meal_details SET deleted_at = NULL WHERE id = ? AND deleted_at IS NOT NULL',
    id,
  );
}

export async function softDeleteMealDetail(
  db: SQLiteDatabase,
  id: string,
  now: string,
): Promise<void> {
  await db.runAsync(
    'UPDATE meal_details SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL',
    now,
    now,
    id,
  );
}
