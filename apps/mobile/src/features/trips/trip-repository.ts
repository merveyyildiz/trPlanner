import type { SQLiteDatabase } from 'expo-sqlite';
import type { SyncChange, SyncEntity } from '@trplanner/shared';

import { SYNC_COLUMNS, upsertSql, valuesOf } from '@/features/data/sql';
import { runInTransaction } from '@/features/data/write-queue';
import { upsertBudget, upsertExpense } from '@/features/expenses/repository';
import { ExpenseBudgetRowSchema, ExpenseRowSchema } from '@/features/expenses/types';
import { upsertItem } from '@/features/itinerary/repository';
import { ItineraryItemRowSchema } from '@/features/itinerary/types';
import { upsertMealDetail } from '@/features/meals/repository';
import { MealDetailRowSchema } from '@/features/meals/types';
import { upsertNote } from '@/features/notes/repository';
import { upsertReminder } from '@/features/reminders/repository';
import { ReminderRowSchema } from '@/features/reminders/types';
import { NoteRowSchema } from '@/features/notes/types';
import { upsertStay } from '@/features/stays/repository';
import { StayRowSchema } from '@/features/stays/types';
import { upsertTransport } from '@/features/transport/repository';
import { TransportRowSchema } from '@/features/transport/types';

import { hasPendingOutboxForEntity } from './outbox-repository';
import {
  DestinationRowSchema,
  TripDayRowSchema,
  TripRowSchema,
  type Destination,
  type Trip,
  type TripDay,
} from './trip-types';

// Column lists are fixed allowlists: identifiers are never built from external input.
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
const UPSERT_TRIP = upsertSql('trips', TRIP_COLUMNS);
const UPSERT_DESTINATION = upsertSql('destinations', DESTINATION_COLUMNS);
const UPSERT_TRIP_DAY = upsertSql('trip_days', TRIP_DAY_COLUMNS);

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

/** The trip's live day for a calendar date (at most one: the unique index). */
export function getDayByTripAndDate(
  db: SQLiteDatabase,
  tripId: string,
  date: string,
): Promise<TripDay | null> {
  return db.getFirstAsync<TripDay>(
    'SELECT * FROM trip_days WHERE trip_id = ? AND date = ? AND deleted_at IS NULL',
    tripId,
    date,
  );
}

export async function getDestinationCounts(db: SQLiteDatabase): Promise<Record<string, number>> {
  const rows = await db.getAllAsync<{ trip_id: string; count: number }>(
    `SELECT trip_id, COUNT(*) AS count FROM destinations
     WHERE deleted_at IS NULL GROUP BY trip_id`,
  );
  return Object.fromEntries(rows.map((row) => [row.trip_id, row.count]));
}

/** Destination names per trip in their stored order, for the trip list subtitle. */
export async function getDestinationNames(db: SQLiteDatabase): Promise<Record<string, string[]>> {
  const rows = await db.getAllAsync<{ trip_id: string; name: string }>(
    `SELECT trip_id, name FROM destinations WHERE deleted_at IS NULL ORDER BY sort_key`,
  );
  const byTrip: Record<string, string[]> = {};
  for (const row of rows) (byTrip[row.trip_id] ??= []).push(row.name);
  return byTrip;
}

export async function getMaxServerSeq(db: SQLiteDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ max_seq: number | null }>(
    `SELECT MAX(seq) AS max_seq FROM (
       SELECT MAX(server_seq) AS seq FROM trips
       UNION ALL SELECT MAX(server_seq) FROM destinations
       UNION ALL SELECT MAX(server_seq) FROM trip_days
       UNION ALL SELECT MAX(server_seq) FROM itinerary_items
       UNION ALL SELECT MAX(server_seq) FROM stays
       UNION ALL SELECT MAX(server_seq) FROM transport
       UNION ALL SELECT MAX(server_seq) FROM meal_details
       UNION ALL SELECT MAX(server_seq) FROM notes
       UNION ALL SELECT MAX(server_seq) FROM reminders
       UNION ALL SELECT MAX(server_seq) FROM expenses
       UNION ALL SELECT MAX(server_seq) FROM expense_budgets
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
  await db.runAsync(
    'UPDATE itinerary_items SET deleted_at = ?, updated_at = ? WHERE trip_id = ? AND deleted_at IS NULL',
    now,
    now,
    id,
  );
  await db.runAsync(
    'UPDATE stays SET deleted_at = ?, updated_at = ? WHERE trip_id = ? AND deleted_at IS NULL',
    now,
    now,
    id,
  );
  await db.runAsync(
    'UPDATE transport SET deleted_at = ?, updated_at = ? WHERE trip_id = ? AND deleted_at IS NULL',
    now,
    now,
    id,
  );
  await db.runAsync(
    'UPDATE meal_details SET deleted_at = ?, updated_at = ? WHERE trip_id = ? AND deleted_at IS NULL',
    now,
    now,
    id,
  );
  await db.runAsync(
    'UPDATE notes SET deleted_at = ?, updated_at = ? WHERE trip_id = ? AND deleted_at IS NULL',
    now,
    now,
    id,
  );
  await db.runAsync(
    'UPDATE reminders SET deleted_at = ?, updated_at = ? WHERE trip_id = ? AND deleted_at IS NULL',
    now,
    now,
    id,
  );
  await db.runAsync(
    'UPDATE expenses SET deleted_at = ?, updated_at = ? WHERE trip_id = ? AND deleted_at IS NULL',
    now,
    now,
    id,
  );
  await db.runAsync(
    'UPDATE expense_budgets SET deleted_at = ?, updated_at = ? WHERE trip_id = ? AND deleted_at IS NULL',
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
  itinerary_items: 'itinerary_items',
  stays: 'stays',
  transport: 'transport',
  meal_details: 'meal_details',
  notes: 'notes',
  reminders: 'reminders',
  expenses: 'expenses',
  expense_budgets: 'expense_budgets',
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
    case 'itinerary_items':
      return upsertItem(db, ItineraryItemRowSchema.parse(row));
    case 'stays':
      return upsertStay(db, StayRowSchema.parse(row));
    case 'transport':
      return upsertTransport(db, TransportRowSchema.parse(row));
    case 'meal_details':
      return upsertMealDetail(db, MealDetailRowSchema.parse(row));
    case 'notes':
      return upsertNote(db, NoteRowSchema.parse(row));
    case 'reminders':
      return upsertReminder(db, ReminderRowSchema.parse(row));
    case 'expenses':
      return upsertExpense(db, ExpenseRowSchema.parse(row));
    case 'expense_budgets':
      return upsertBudget(db, ExpenseBudgetRowSchema.parse(row));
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
