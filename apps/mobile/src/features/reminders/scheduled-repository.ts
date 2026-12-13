import type { SQLiteDatabase } from 'expo-sqlite';

import { runInTransaction } from '@/features/data/write-queue';

// Device-only projection of what was handed to the OS (not synced, not the decision source).

export interface ScheduledNotificationRow {
  key: string;
  reminder_id: string;
  trip_id: string;
  fire_at: string;
  title: string;
  body: string | null;
  scheduled_at: string;
}

export function getScheduledNotifications(db: SQLiteDatabase): Promise<ScheduledNotificationRow[]> {
  return db.getAllAsync<ScheduledNotificationRow>(
    'SELECT * FROM scheduled_notifications ORDER BY fire_at ASC, key ASC',
  );
}

/** Replaces the whole projection in one transaction. */
export async function replaceScheduledNotifications(
  db: SQLiteDatabase,
  rows: readonly ScheduledNotificationRow[],
): Promise<void> {
  await runInTransaction(db, async (tx) => {
    await tx.runAsync('DELETE FROM scheduled_notifications');
    for (const row of rows) {
      await tx.runAsync(
        `INSERT INTO scheduled_notifications (key, reminder_id, trip_id, fire_at, title, body, scheduled_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        row.key,
        row.reminder_id,
        row.trip_id,
        row.fire_at,
        row.title,
        row.body,
        row.scheduled_at,
      );
    }
  });
}
