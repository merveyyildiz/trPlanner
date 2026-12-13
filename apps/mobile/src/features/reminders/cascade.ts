import type { SQLiteDatabase } from 'expo-sqlite';

import { softDeleteReminder } from './repository';

/**
 * Reminders need no local tombstone when their item or stay is deleted: readers only see reminders
 * whose parent is live (repository VISIBLE) and the server tombstones them itself when the parent
 * delete applies. A separate reminder delete would apply even when the parent delete conflicts and
 * lose the reminder for good (same lesson as notes, ADR 0018).
 *
 * One case needs work: the parent never reached the server, so its queued reminder creates would be
 * rejected (parent missing). Those queued writes are dropped and the reminders hidden for good.
 */
export async function dropQueuedReminderWrites(
  tx: SQLiteDatabase,
  parent: { itemId: string } | { stayId: string },
  now: string,
): Promise<void> {
  const [column, id] = 'itemId' in parent ? ['item_id', parent.itemId] : ['stay_id', parent.stayId];
  // `column` comes from the two literals above, never from input.
  const rows = await tx.getAllAsync<{ id: string }>(
    `SELECT id FROM reminders WHERE ${column} = ? AND deleted_at IS NULL`,
    id,
  );
  for (const row of rows) {
    await tx.runAsync("DELETE FROM outbox WHERE entity = 'reminders' AND entity_id = ?", row.id);
    await softDeleteReminder(tx, row.id, now);
  }
}
