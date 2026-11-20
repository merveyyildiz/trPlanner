import type { SQLiteDatabase } from 'expo-sqlite';

import { SYNC_COLUMNS, upsertSql, valuesOf } from '@/features/data/sql';

import type { ItineraryItem } from './types';

export const ITEM_COLUMNS = [
  'trip_id',
  'day_id',
  'kind',
  'title',
  'description',
  'start_local',
  'start_tz',
  'end_local',
  'end_tz',
  'duration_minutes',
  'location_text',
  'cost_minor',
  'cost_currency',
  'booking_ref',
  'booking_url',
  'sort_key',
  ...SYNC_COLUMNS,
] as const;

const UPSERT_ITEM = upsertSql('itinerary_items', ITEM_COLUMNS);

// ---- reads (live rows only, by sort_key then id: AGENTS rule 2) -------------------------
// `id` breaks ties exactly like the server's ORDER BY, so two devices that picked the same
// sort_key offline still agree on the order.

export function getItemsByDayId(db: SQLiteDatabase, dayId: string): Promise<ItineraryItem[]> {
  return db.getAllAsync<ItineraryItem>(
    `SELECT * FROM itinerary_items WHERE day_id = ? AND deleted_at IS NULL
     ORDER BY sort_key ASC, id ASC`,
    dayId,
  );
}

/**
 * Ideas (Fikirler): the trip's items that are not scheduled on a day. Items whose day was deleted
 * (a pulled tombstone while an offline create still points at it) count as ideas, so they never
 * vanish; this is read-side only, nothing is rewritten.
 */
export function getIdeasByTripId(db: SQLiteDatabase, tripId: string): Promise<ItineraryItem[]> {
  return db.getAllAsync<ItineraryItem>(
    `SELECT * FROM itinerary_items
     WHERE trip_id = ? AND deleted_at IS NULL
       AND (day_id IS NULL OR day_id NOT IN (SELECT id FROM trip_days WHERE deleted_at IS NULL))
     ORDER BY sort_key ASC, id ASC`,
    tripId,
  );
}

export function getItemById(db: SQLiteDatabase, id: string): Promise<ItineraryItem | null> {
  return db.getFirstAsync<ItineraryItem>(
    'SELECT * FROM itinerary_items WHERE id = ? AND deleted_at IS NULL',
    id,
  );
}

export function getItemsByTripId(db: SQLiteDatabase, tripId: string): Promise<ItineraryItem[]> {
  return db.getAllAsync<ItineraryItem>(
    `SELECT * FROM itinerary_items WHERE trip_id = ? AND deleted_at IS NULL
     ORDER BY sort_key ASC, id ASC`,
    tripId,
  );
}

/** Live item counts per day plus the number of ideas, for the day picker and the day strip. */
export async function getItemCounts(
  db: SQLiteDatabase,
  tripId: string,
): Promise<{ byDay: Record<string, number>; ideas: number }> {
  const rows = await db.getAllAsync<{ day_id: string | null; count: number }>(
    // A day that is gone (tombstoned/missing) groups with NULL: those items are shown as ideas.
    `SELECT d.id AS day_id, COUNT(*) AS count FROM itinerary_items i
     LEFT JOIN trip_days d ON d.id = i.day_id AND d.deleted_at IS NULL
     WHERE i.trip_id = ? AND i.deleted_at IS NULL GROUP BY d.id`,
    tripId,
  );
  const byDay: Record<string, number> = {};
  let ideas = 0;
  for (const row of rows) {
    if (row.day_id === null) {
      ideas = row.count;
    } else {
      byDay[row.day_id] = row.count;
    }
  }
  return { byDay, ideas };
}

// ---- writes (callers own the transaction) -----------------------------------------------

export async function upsertItem(db: SQLiteDatabase, item: ItineraryItem): Promise<void> {
  await db.runAsync(UPSERT_ITEM, valuesOf(item, ITEM_COLUMNS));
}

export async function softDeleteItem(db: SQLiteDatabase, id: string, now: string): Promise<void> {
  await db.runAsync(
    'UPDATE itinerary_items SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL',
    now,
    now,
    id,
  );
}
