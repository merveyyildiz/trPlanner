import type { SQLiteDatabase } from 'expo-sqlite';

import { getLiveTransportRow, reviveTransport, softDeleteTransport } from './repository';

/**
 * Hides an item's transport detail on this device WITHOUT queueing a delete (ADR 0018). The server
 * tombstones the detail itself when the item delete applies, and that tombstone comes back on pull.
 * A separate detail delete would apply even when the item delete conflicts, so "keep the updated
 * item" would bring the item back with its detail gone for good.
 * When the item itself never reached the server, the detail's queued create is dropped too (the
 * item's create/delete pair cancels out). No-op when there is no live detail.
 */
export async function tombstoneTransportDetail(
  tx: SQLiteDatabase,
  itemId: string,
  now: string,
): Promise<void> {
  const detail = await getLiveTransportRow(tx, itemId);
  if (detail === null) {
    return;
  }
  await softDeleteTransport(tx, itemId, now);
  const item = await tx.getFirstAsync<{ version: number }>(
    'SELECT version FROM itinerary_items WHERE id = ?',
    itemId,
  );
  // The outbox has no in-flight status, so version 0 can also be a create the server just applied:
  // worst case the detail stays on the server under a deleted item, hidden by the ACTIVE join.
  if (item !== null && item.version === 0) {
    await tx.runAsync(
      "DELETE FROM outbox WHERE entity = 'transport' AND entity_id = ? AND op = 'create'",
      itemId,
    );
  }
}

/** The item came back (the other device's version was kept): its detail was never deleted on the server. */
export async function restoreTransportDetail(tx: SQLiteDatabase, itemId: string): Promise<void> {
  await reviveTransport(tx, itemId);
}
