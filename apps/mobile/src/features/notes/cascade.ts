import type { SQLiteDatabase } from 'expo-sqlite';

import { softDeleteNote } from './repository';

/**
 * Notes need no local tombstone when their item or stay is deleted: readers only see notes whose
 * parent is live (repository VISIBLE), the server tombstones them itself when the parent delete
 * applies, and "keep the updated item" brings the parent, and so its notes, back without having to
 * tell the user's own deleted notes from the cascade's. A separate note delete would apply even
 * when the parent delete conflicts and lose the note for good (ADR 0018, the 7a reviewer's finding).
 *
 * One case needs work: the parent never reached the server, so its create/delete pair cancels out
 * and a queued note create would be rejected (parent missing). Those queued writes are dropped and
 * the notes hidden for good. The outbox has no in-flight status, so a parent create the server just
 * applied looks the same; worst case its notes survive on the server under a deleted parent and
 * are hidden there too.
 */
export async function dropQueuedNoteWrites(
  tx: SQLiteDatabase,
  parent: { itemId: string } | { stayId: string },
  now: string,
): Promise<void> {
  const [column, id] = 'itemId' in parent ? ['item_id', parent.itemId] : ['stay_id', parent.stayId];
  // `column` comes from the two literals above, never from input.
  const notes = await tx.getAllAsync<{ id: string }>(
    `SELECT id FROM notes WHERE ${column} = ? AND deleted_at IS NULL`,
    id,
  );
  for (const note of notes) {
    await tx.runAsync("DELETE FROM outbox WHERE entity = 'notes' AND entity_id = ?", note.id);
    await softDeleteNote(tx, note.id, now);
  }
}
