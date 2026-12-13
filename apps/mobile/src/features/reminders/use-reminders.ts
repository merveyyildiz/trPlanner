import { useMemo } from 'react';
import type { SQLiteDatabase } from 'expo-sqlite';
import type { ReminderSource } from '@trplanner/shared';

import { useDbQuery } from '@/features/data/use-db-query';
import { CONFLICT_MARKER } from '@/features/trips/trip-types';
import { useNow } from '@/features/overview/use-now';

import {
  getReminderSourcesForDay,
  getRemindersForTarget,
  getVisibleReminderById,
} from './repository';
import { activeKeysOf } from './active-targets';
import { reminderTargetKey, type Reminder, type ReminderTarget } from './types';

// UI reads from SQLite only; writes go through ./operations.

/** The visible reminders of one item or stay (a stay's two anchors together). */
export function useReminders(target: ReminderTarget): {
  reminders: Reminder[];
  loading: boolean;
  error: Error | null;
  refresh: () => void;
} {
  const query = useDbQuery((db) => getRemindersForTarget(db, target), [reminderTargetKey(target)]);
  return {
    reminders: query.data ?? [],
    loading: query.loading,
    error: query.error,
    refresh: query.refresh,
  };
}

/** One reminder for its editor; null once it is deleted (here or on another device). */
export function useReminder(reminderId: string | null): {
  reminder: Reminder | null;
  loading: boolean;
  error: Error | null;
} {
  const query = useDbQuery(
    async (db) => (reminderId === null ? null : getVisibleReminderById(db, reminderId)),
    [reminderId],
  );
  return { reminder: query.data ?? null, loading: query.loading, error: query.error };
}

async function loadDaySources(
  db: SQLiteDatabase,
  dayId: string,
): Promise<{ date: string; sources: ReminderSource[] } | null> {
  return getReminderSourcesForDay(db, dayId);
}

const EMPTY: ReadonlySet<string> = new Set();

/**
 * Timeline bell input: keys of the day's targets with a live, enabled, resolvable reminder that will
 * still fire (fire time ahead). One read from SQLite, re-evaluated on the minute tick. Notification
 * permission is a separate input (the bell turns into BellOff, it does not disappear).
 */
export function useActiveReminderTargets(dayId: string | null): ReadonlySet<string> {
  const now = useNow();
  const query = useDbQuery(
    async (db) => (dayId === null ? null : loadDaySources(db, dayId)),
    [dayId],
  );
  const data = query.data;
  const minute = Math.floor(now.getTime() / 60_000);
  return useMemo(
    // `minute` re-runs the evaluation each tick without re-querying.
    () =>
      data === null ? EMPTY : activeKeysOf(data.sources, data.date, new Date(minute * 60_000)),
    [data, minute],
  );
}

/** Ids of reminders with an unsent local change ("Henüz eşitlenmedi"). */
export async function getPendingReminderIds(db: SQLiteDatabase): Promise<Set<string>> {
  const rows = await db.getAllAsync<{ entity_id: string }>(
    `SELECT DISTINCT entity_id FROM outbox
     WHERE entity = 'reminders' AND (last_error IS NULL OR last_error != ?)`,
    CONFLICT_MARKER,
  );
  return new Set(rows.map((row) => row.entity_id));
}

export function usePendingReminderIds(): ReadonlySet<string> {
  const query = useDbQuery(getPendingReminderIds, []);
  return query.data ?? EMPTY;
}
