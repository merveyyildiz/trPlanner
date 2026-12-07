import type { SQLiteDatabase } from 'expo-sqlite';

import { SYNC_COLUMNS, upsertSql, valuesOf } from '@/features/data/sql';
import type { ItineraryItem } from '@/features/itinerary/types';

import type { TransportDetail } from './types';

export const TRANSPORT_COLUMNS = [
  'trip_id',
  'mode',
  'carrier',
  'number',
  'from_name',
  'to_name',
  'from_code',
  'to_code',
  'terminal',
  'gate',
  'platform',
  'coach',
  'seat',
  'travel_class',
  ...SYNC_COLUMNS,
] as const;

const UPSERT_TRANSPORT = upsertSql('transport', TRANSPORT_COLUMNS);

// A detail row is ACTIVE only while its item is live AND still of kind `transport`: the server
// does not tombstone a detail when the item's kind changes, and a detail can arrive before its
// item. Every reader below applies the same rule through the join.
const ACTIVE = `t.deleted_at IS NULL AND i.deleted_at IS NULL AND i.kind = 'transport'`;

// ---- reads ------------------------------------------------------------------------------

export function getActiveTransport(
  db: SQLiteDatabase,
  itemId: string,
): Promise<TransportDetail | null> {
  return db.getFirstAsync<TransportDetail>(
    `SELECT t.* FROM transport t JOIN itinerary_items i ON i.id = t.id
     WHERE t.id = ? AND ${ACTIVE}`,
    itemId,
  );
}

export function getActiveTransportByTripId(
  db: SQLiteDatabase,
  tripId: string,
): Promise<TransportDetail[]> {
  return db.getAllAsync<TransportDetail>(
    `SELECT t.* FROM transport t JOIN itinerary_items i ON i.id = t.id
     WHERE t.trip_id = ? AND ${ACTIVE}`,
    tripId,
  );
}

/** The details of one day's items, for row labels (one query instead of one per row). */
export function getActiveTransportByDayId(
  db: SQLiteDatabase,
  dayId: string,
): Promise<TransportDetail[]> {
  return db.getAllAsync<TransportDetail>(
    `SELECT t.* FROM transport t JOIN itinerary_items i ON i.id = t.id
     WHERE i.day_id = ? AND ${ACTIVE}`,
    dayId,
  );
}

/**
 * Transport items of the trip that sit on a scheduled day OTHER than `dayId` and arrive (local end
 * date) on `date`: the sources of the derived arrival rows. Ideas are not scheduled, so no row.
 */
export async function getArrivalSources(
  db: SQLiteDatabase,
  tripId: string,
  dayId: string,
  date: string,
): Promise<{ item: ItineraryItem; transport: TransportDetail | null }[]> {
  const items = await db.getAllAsync<ItineraryItem>(
    `SELECT i.* FROM itinerary_items i
     JOIN trip_days d ON d.id = i.day_id AND d.deleted_at IS NULL
     WHERE i.trip_id = ? AND i.kind = 'transport' AND i.deleted_at IS NULL
       AND i.day_id != ? AND substr(i.end_local, 1, 10) = ?
     ORDER BY i.sort_key ASC, i.id ASC`,
    tripId,
    dayId,
    date,
  );
  const out: { item: ItineraryItem; transport: TransportDetail | null }[] = [];
  for (const item of items) {
    out.push({ item, transport: await getActiveTransport(db, item.id) });
  }
  return out;
}

/** Live detail rows regardless of their item (for cascades that tombstone them). */
export function getLiveTransportRowsByTripId(
  db: SQLiteDatabase,
  tripId: string,
): Promise<TransportDetail[]> {
  return db.getAllAsync<TransportDetail>(
    'SELECT * FROM transport WHERE trip_id = ? AND deleted_at IS NULL',
    tripId,
  );
}

export function getLiveTransportRow(
  db: SQLiteDatabase,
  id: string,
): Promise<TransportDetail | null> {
  return db.getFirstAsync<TransportDetail>(
    'SELECT * FROM transport WHERE id = ? AND deleted_at IS NULL',
    id,
  );
}

// ---- writes (callers own the transaction) -----------------------------------------------

export async function upsertTransport(db: SQLiteDatabase, row: TransportDetail): Promise<void> {
  await db.runAsync(UPSERT_TRANSPORT, valuesOf(row, TRANSPORT_COLUMNS));
}

/** Clears a local-only tombstone (the server copy was never deleted). */
export async function reviveTransport(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync(
    'UPDATE transport SET deleted_at = NULL WHERE id = ? AND deleted_at IS NOT NULL',
    id,
  );
}

export async function softDeleteTransport(
  db: SQLiteDatabase,
  id: string,
  now: string,
): Promise<void> {
  await db.runAsync(
    'UPDATE transport SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL',
    now,
    now,
    id,
  );
}
