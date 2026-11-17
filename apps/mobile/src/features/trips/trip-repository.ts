import type { SQLiteDatabase } from 'expo-sqlite';
import type { SyncChange, SyncEntity } from '@trplanner/shared';

import { runInTransaction } from '@/features/data/write-queue';

import { hasPendingOutboxForEntity } from './outbox-repository';
import {
  DestinationRowSchema,
  TripDayRowSchema,
  TripRowSchema,
  type Destination,
  type Item,
  type Trip,
  type TripDay,
} from './trip-types';

// Column lists are fixed allowlists: identifiers are never built from external input.
const SYNC_COLUMNS = ['version', 'server_seq', 'created_at', 'updated_at', 'deleted_at'] as const;
const TRIP_COLUMNS = [
  'name',
  'start_date',
  'end_date',
  'primary_timezone',
  'cover_url',
  ...SYNC_COLUMNS,
] as const;
const DESTINATION_COLUMNS = [
  'trip_id',
  'name',
  'country_code',
  'timezone',
  'lat',
  'lng',
  'sort_key',
  ...SYNC_COLUMNS,
] as const;
const TRIP_DAY_COLUMNS = [
  'trip_id',
  'date',
  'timezone',
  'title',
  'destination_id',
  ...SYNC_COLUMNS,
] as const;
const ITEM_COLUMNS = [
  'trip_id',
  'day_id',
  'kind',
  'title',
  'description',
  'start_time',
  'end_time',
  'duration_minutes',
  'cost_amount',
  'cost_currency',
  'location_name',
  'lat',
  'lng',
  'tags',
  'sort_key',
  ...SYNC_COLUMNS,
] as const;

type SqlValue = string | number | null;

function upsertSql(table: string, columns: readonly string[]): string {
  const all = ['id', ...columns];
  const placeholders = all.map(() => '?').join(', ');
  const updates = columns.map((column) => `${column} = excluded.${column}`).join(', ');
  // ON CONFLICT DO UPDATE instead of INSERT OR REPLACE: REPLACE deletes the row first, which
  // trips the foreign keys of children that still point at it.
  return `INSERT INTO ${table} (${all.join(', ')}) VALUES (${placeholders})
          ON CONFLICT(id) DO UPDATE SET ${updates}`;
}

const UPSERT_TRIP = upsertSql('trips', TRIP_COLUMNS);
const UPSERT_DESTINATION = upsertSql('destinations', DESTINATION_COLUMNS);
const UPSERT_TRIP_DAY = upsertSql('trip_days', TRIP_DAY_COLUMNS);
const UPSERT_ITEM = upsertSql('items', ITEM_COLUMNS);

function valuesOf(row: Record<string, SqlValue>, columns: readonly string[]): SqlValue[] {
  return ['id', ...columns].map((column) => row[column] ?? null);
}

// ---- reads (live rows only) -------------------------------------------------------------

export function getAllTrips(db: SQLiteDatabase): Promise<Trip[]> {
  return db.getAllAsync<Trip>(
    `SELECT * FROM trips WHERE deleted_at IS NULL
     ORDER BY start_date IS NULL, start_date ASC, created_at DESC`,
  );
}

export function getTripById(db: SQLiteDatabase, id: string): Promise<Trip | null> {
  return db.getFirstAsync<Trip>('SELECT * FROM trips WHERE id = ? AND deleted_at IS NULL', id);
}

export function getDestinationsByTripId(
  db: SQLiteDatabase,
  tripId: string,
): Promise<Destination[]> {
  return db.getAllAsync<Destination>(
    'SELECT * FROM destinations WHERE trip_id = ? AND deleted_at IS NULL ORDER BY sort_key ASC',
    tripId,
  );
}

export function getDestinationById(db: SQLiteDatabase, id: string): Promise<Destination | null> {
  return db.getFirstAsync<Destination>(
    'SELECT * FROM destinations WHERE id = ? AND deleted_at IS NULL',
    id,
  );
}

export function getDaysByTripId(db: SQLiteDatabase, tripId: string): Promise<TripDay[]> {
  return db.getAllAsync<TripDay>(
    'SELECT * FROM trip_days WHERE trip_id = ? AND deleted_at IS NULL ORDER BY date ASC',
    tripId,
  );
}

export function getTripDayById(db: SQLiteDatabase, id: string): Promise<TripDay | null> {
  return db.getFirstAsync<TripDay>(
    'SELECT * FROM trip_days WHERE id = ? AND deleted_at IS NULL',
    id,
  );
}

export async function getDestinationCounts(db: SQLiteDatabase): Promise<Record<string, number>> {
  const rows = await db.getAllAsync<{ trip_id: string; count: number }>(
    `SELECT trip_id, COUNT(*) AS count FROM destinations
     WHERE deleted_at IS NULL GROUP BY trip_id`,
  );
  return Object.fromEntries(rows.map((row) => [row.trip_id, row.count]));
}

export function getItemsByDayId(db: SQLiteDatabase, dayId: string): Promise<Item[]> {
  return db.getAllAsync<Item>(
    'SELECT * FROM items WHERE day_id = ? AND deleted_at IS NULL ORDER BY sort_key ASC',
    dayId,
  );
}

export function getItemById(db: SQLiteDatabase, id: string): Promise<Item | null> {
  return db.getFirstAsync<Item>('SELECT * FROM items WHERE id = ? AND deleted_at IS NULL', id);
}

export function getItemsByTripId(db: SQLiteDatabase, tripId: string): Promise<Item[]> {
  return db.getAllAsync<Item>(
    'SELECT * FROM items WHERE trip_id = ? AND deleted_at IS NULL ORDER BY sort_key ASC',
    tripId,
  );
}

export async function getMaxServerSeq(db: SQLiteDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ max_seq: number | null }>(
    `SELECT MAX(seq) AS max_seq FROM (
       SELECT MAX(server_seq) AS seq FROM trips
       UNION ALL SELECT MAX(server_seq) FROM destinations
       UNION ALL SELECT MAX(server_seq) FROM trip_days
     )`,
  );
  return row?.max_seq ?? 0;
}

// ---- writes (callers own the transaction) -----------------------------------------------

export async function upsertTrip(db: SQLiteDatabase, trip: Trip): Promise<void> {
  await db.runAsync(UPSERT_TRIP, valuesOf(trip, TRIP_COLUMNS));
}

export async function upsertDestination(db: SQLiteDatabase, dest: Destination): Promise<void> {
  await db.runAsync(UPSERT_DESTINATION, valuesOf(dest, DESTINATION_COLUMNS));
}

export async function upsertTripDay(db: SQLiteDatabase, day: TripDay): Promise<void> {
  await db.runAsync(UPSERT_TRIP_DAY, valuesOf(day, TRIP_DAY_COLUMNS));
}

export async function upsertItem(db: SQLiteDatabase, item: Item): Promise<void> {
  await db.runAsync(UPSERT_ITEM, valuesOf(item, ITEM_COLUMNS));
}

export async function softDeleteItem(db: SQLiteDatabase, id: string, now: string): Promise<void> {
  await db.runAsync(
    'UPDATE items SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL',
    now,
    now,
    id,
  );
}

export async function softDeleteTrip(db: SQLiteDatabase, id: string, now: string): Promise<void> {
  await db.runAsync(
    'UPDATE trips SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL',
    now,
    now,
    id,
  );
  await db.runAsync(
    'UPDATE destinations SET deleted_at = ?, updated_at = ? WHERE trip_id = ? AND deleted_at IS NULL',
    now,
    now,
    id,
  );
  await db.runAsync(
    'UPDATE trip_days SET deleted_at = ?, updated_at = ? WHERE trip_id = ? AND deleted_at IS NULL',
    now,
    now,
    id,
  );
}

export async function softDeleteDestination(
  db: SQLiteDatabase,
  id: string,
  now: string,
): Promise<void> {
  await db.runAsync(
    'UPDATE destinations SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL',
    now,
    now,
    id,
  );
}

export async function softDeleteTripDay(
  db: SQLiteDatabase,
  id: string,
  now: string,
): Promise<void> {
  await db.runAsync(
    'UPDATE trip_days SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL',
    now,
    now,
    id,
  );
}

const ENTITY_TABLE: Record<SyncEntity, string> = {
  trips: 'trips',
  destinations: 'destinations',
  trip_days: 'trip_days',
};

/** Records the server's version and cursor position for a row after an accepted mutation. */
export async function setServerVersion(
  db: SQLiteDatabase,
  entity: SyncEntity,
  id: string,
  version: number,
  serverSeq: number,
): Promise<void> {
  await db.runAsync(
    `UPDATE ${ENTITY_TABLE[entity]} SET version = ?, server_seq = ? WHERE id = ?`,
    version,
    serverSeq,
    id,
  );
}

/** Validates a server row (pull page or conflict payload) and upserts it. Throws on bad shape. */
export async function upsertWireRow(
  db: SQLiteDatabase,
  entity: SyncEntity,
  row: Record<string, unknown>,
): Promise<void> {
  switch (entity) {
    case 'trips':
      return upsertTrip(db, TripRowSchema.parse(row));
    case 'destinations':
      return upsertDestination(db, DestinationRowSchema.parse(row));
    case 'trip_days':
      return upsertTripDay(db, TripDayRowSchema.parse(row));
    default: {
      const unreachable: never = entity;
      return unreachable;
    }
  }
}

/**
 * Applies a pull page inside the caller's transaction. Rows with unsent local edits are skipped
 * so the pending mutation, not the older server copy, decides their fate; the cursor still moves
 * on because the push result carries the authoritative version.
 */
export async function applyPullChangesWithin(
  db: SQLiteDatabase,
  changes: readonly SyncChange[],
): Promise<void> {
  // Children may legitimately arrive before a parent inside one page; check at commit instead.
  await db.execAsync('PRAGMA defer_foreign_keys = ON');
  for (const change of changes) {
    const id = change.row.id;
    if (typeof id === 'string' && (await hasPendingOutboxForEntity(db, change.entity, id))) {
      continue;
    }
    await upsertWireRow(db, change.entity, change.row);
  }
}

export function applyPullChanges(
  db: SQLiteDatabase,
  changes: readonly SyncChange[],
): Promise<void> {
  return runInTransaction(db, (tx) => applyPullChangesWithin(tx, changes));
}
