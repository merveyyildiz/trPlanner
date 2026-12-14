import type { SQLiteDatabase } from 'expo-sqlite';

import { runInTransaction } from '@/features/data/write-queue';

export async function getMeta(db: SQLiteDatabase, key: string): Promise<string | null> {
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM sync_meta WHERE key = ?',
    key,
  );
  return row?.value ?? null;
}

export async function setMeta(db: SQLiteDatabase, key: string, value: string): Promise<void> {
  await db.runAsync(
    'INSERT INTO sync_meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    key,
    value,
  );
}

export async function getCursor(db: SQLiteDatabase): Promise<number> {
  const value = Number(await getMeta(db, 'cursor'));
  return Number.isInteger(value) && value >= 0 ? value : 0;
}

export async function setCursor(db: SQLiteDatabase, cursor: number): Promise<void> {
  await setMeta(db, 'cursor', String(cursor));
}

export async function getLastSyncAt(db: SQLiteDatabase): Promise<string | null> {
  return getMeta(db, 'last_sync_at');
}

export async function setLastSyncAt(db: SQLiteDatabase, iso: string): Promise<void> {
  await setMeta(db, 'last_sync_at', iso);
}

/**
 * Binds the on-device replica to one account. When a different user signs in, the previous
 * user's rows, queued edits and sync cursor are discarded so nothing leaks across accounts.
 * (The logout flow already warns when unsynced changes exist.)
 */
export async function ensureDatabaseOwner(db: SQLiteDatabase, userId: string): Promise<void> {
  const owner = await getMeta(db, 'owner_user_id');
  if (owner === userId) {
    return;
  }
  await runInTransaction(db, async (tx) => {
    if (owner !== null) {
      await tx.execAsync(`
        DELETE FROM outbox;
        DELETE FROM documents;
        DELETE FROM expenses;
        DELETE FROM expense_budgets;
        DELETE FROM reminders;
        DELETE FROM scheduled_notifications;
        DELETE FROM notes;
        DELETE FROM meal_details;
        DELETE FROM transport;
        DELETE FROM stays;
        DELETE FROM itinerary_items;
        DELETE FROM trip_days;
        DELETE FROM destinations;
        DELETE FROM trips;
        DELETE FROM sync_meta WHERE key IN ('last_sync_at');
      `);
      await setCursor(tx, 0);
    }
    await setMeta(tx, 'owner_user_id', userId);
  });
}
