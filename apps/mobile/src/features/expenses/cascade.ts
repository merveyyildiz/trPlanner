import type { SQLiteDatabase } from 'expo-sqlite';

import { softDeleteExpense } from './repository';

/**
 * Expenses need no local tombstone when their item or stay is deleted: readers only see expenses
 * whose link target is live (repository VISIBLE) and the server tombstones them itself when the
 * parent delete applies. A separate expense delete would apply even when the parent delete
 * conflicts and lose a money record for good (same lesson as notes and reminders).
 *
 * One case needs work: the parent never reached the server, so queued expense creates would be
 * rejected (target missing). Those queued writes are dropped and the expenses hidden for good.
 */
export async function dropQueuedExpenseWrites(
  tx: SQLiteDatabase,
  parent: { itemId: string } | { stayId: string },
  now: string,
): Promise<void> {
  const [column, id] = 'itemId' in parent ? ['item_id', parent.itemId] : ['stay_id', parent.stayId];
  // `column` comes from the two literals above, never from input.
  const rows = await tx.getAllAsync<{ id: string }>(
    `SELECT id FROM expenses WHERE ${column} = ? AND deleted_at IS NULL`,
    id,
  );
  for (const row of rows) {
    await tx.runAsync("DELETE FROM outbox WHERE entity = 'expenses' AND entity_id = ?", row.id);
    await softDeleteExpense(tx, row.id, now);
  }
}
