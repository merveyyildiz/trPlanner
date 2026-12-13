import { randomUUID } from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

import { coalesceOutboxEntry } from './outbox-repository';
// Tables whose rows hang off a trip through `trip_id`; the server cascades a trip tombstone to all
// of them, so a trip delete is a single mutation (ADR 0018, same idea as transport/cascade.ts).
const CHILD_TABLES = [
  'destinations',
  'trip_days',
  'itinerary_items',
  'stays',
  'transport',
  'meal_details',
  'notes',
  'reminders',
  'expenses',
  'expense_budgets',
] as const;

/**
 * True while the trip's create is still in the outbox, i.e. the server (as far as this device
 * knows) has never seen the trip. The outbox has no in-flight status, so a create the server has
 * just applied looks the same: worst case the trip survives on the server and the next pull brings
 * it back, which loses nothing.
 */
export async function hasQueuedTripCreate(db: SQLiteDatabase, tripId: string): Promise<boolean> {
  const row = await db.getFirstAsync<{ found: number }>(
    "SELECT 1 AS found FROM outbox WHERE entity = 'trips' AND entity_id = ? AND op = 'create' LIMIT 1",
    tripId,
  );
  return row !== null;
}

/**
 * Removes everything queued for a trip and its children. Only for a trip that never reached the
 * server: its children cannot be created there either (the parent is missing), and the user has
 * deleted the whole thing, so nothing is lost.
 */
export async function dropOutboxOfTrip(tx: SQLiteDatabase, tripId: string): Promise<void> {
  await tx.runAsync("DELETE FROM outbox WHERE entity = 'trips' AND entity_id = ?", tripId);
  for (const table of CHILD_TABLES) {
    // Table names come from the fixed list above, never from input.
    await tx.runAsync(
      `DELETE FROM outbox WHERE entity = '${table}'
         AND entity_id IN (SELECT id FROM ${table} WHERE trip_id = ?)`,
      tripId,
    );
  }
}

/**
 * The other device's trip was kept: its children were never deleted on the server, so the local
 * tombstones written by the trip delete are cleared. Only rows stamped with the trip delete's own
 * timestamp come back; children the user deleted individually earlier keep their tombstone.
 *
 * The local unique index allows one live day per date. If a live day already holds the date of a
 * stamped day (e.g. pulled from the other device), the stamped day stays hidden and its stamped
 * items move to the live day through a queued update, so neither day's items are lost.
 * Rare: it needs a stamped day whose server tombstone the pull skipped (it had a pending edit)
 * while another device recreated that date. The repointed item's update can then surface as a
 * field conflict on the server; the user is asked, nothing is silently lost.
 */
export async function restoreTripChildren(
  tx: SQLiteDatabase,
  tripId: string,
  deletedAt: string,
): Promise<void> {
  const twins = await tx.getAllAsync<{ stamped_id: string; live_id: string }>(
    `SELECT s.id AS stamped_id, l.id AS live_id FROM trip_days s
       JOIN trip_days l ON l.trip_id = s.trip_id AND l.date = s.date AND l.deleted_at IS NULL
      WHERE s.trip_id = ? AND s.deleted_at = ?`,
    tripId,
    deletedAt,
  );
  for (const twin of twins) {
    const items = await tx.getAllAsync<{ id: string; version: number }>(
      'SELECT id, version FROM itinerary_items WHERE day_id = ? AND deleted_at = ?',
      twin.stamped_id,
      deletedAt,
    );
    for (const item of items) {
      await tx.runAsync(
        'UPDATE itinerary_items SET day_id = ? WHERE id = ?',
        twin.live_id,
        item.id,
      );
      await coalesceOutboxEntry(tx, {
        id: randomUUID(),
        mutation_id: randomUUID(),
        entity: 'itinerary_items',
        entity_id: item.id,
        op: 'update',
        patch: JSON.stringify({ day_id: twin.live_id }),
        base_version: item.version,
        base_snapshot: JSON.stringify({ day_id: twin.stamped_id }),
        created_at: deletedAt,
      });
    }
  }
  await tx.runAsync(
    `UPDATE trip_days SET deleted_at = NULL WHERE trip_id = ? AND deleted_at = ?
       AND NOT EXISTS (SELECT 1 FROM trip_days l WHERE l.trip_id = trip_days.trip_id
                         AND l.date = trip_days.date AND l.deleted_at IS NULL)`,
    tripId,
    deletedAt,
  );
  for (const table of CHILD_TABLES.filter((t) => t !== 'trip_days')) {
    await tx.runAsync(
      `UPDATE ${table} SET deleted_at = NULL WHERE trip_id = ? AND deleted_at = ?`,
      tripId,
      deletedAt,
    );
  }
}
