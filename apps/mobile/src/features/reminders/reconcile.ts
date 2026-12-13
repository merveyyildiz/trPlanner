import type { SQLiteDatabase } from 'expo-sqlite';
import {
  computeDesiredNotifications,
  type DesiredNotification,
  type ReminderSkip,
} from '@trplanner/shared';

import { getMeta, setMeta } from '@/features/trips/sync-meta-repository';

import {
  REMINDER_KEY_PREFIX,
  type ExactAlarmState,
  type NotificationAdapter,
  type PermissionState,
} from './notifications/notifications-adapter.types';
import { getReminderSources } from './repository';
import {
  getScheduledNotifications,
  replaceScheduledNotifications,
  type ScheduledNotificationRow,
} from './scheduled-repository';

export const META_EXACT_STATE = 'rem_exact_state';
export const META_EXACT_HINT_DISMISSED = 'rem_exact_hint_dismissed';

export interface ReconcileResult {
  /** `unsupported` = web (computed only), `no_permission` = nothing may be scheduled, `ok`. */
  status: 'ok' | 'unsupported' | 'no_permission';
  permission: PermissionState;
  exactAlarm: ExactAlarmState;
  desired: DesiredNotification[];
  skipped: ReminderSkip[];
  scheduled: string[];
  cancelled: string[];
  failed: string[];
  /** The exact-alarm grant changed, so everything was cancelled and scheduled again. */
  fullReschedule: boolean;
  at: string;
}

function dataOf(item: DesiredNotification): {
  v: 1;
  kind: 'reminder';
  reminderId: string;
  tripId: string;
  target: 'item' | 'stay';
  targetId: string;
} {
  return {
    v: 1,
    kind: 'reminder',
    reminderId: item.reminderId,
    tripId: item.tripId,
    target: item.targetType,
    targetId: item.targetId,
  };
}

/**
 * Makes the OS match the reminders (ADR 0020 Part 4). The OS pending list, filtered to our `rem:`
 * prefix, is authoritative; identifiers are deterministic keys, so scheduling an existing key replaces
 * it and running twice changes nothing. `scheduled_notifications` is rewritten afterwards as a
 * projection only. Never throws for an OS failure of one notification: it is reported in `failed`
 * and retried by the next run.
 */
export async function reconcile(
  db: SQLiteDatabase,
  adapter: NotificationAdapter,
  now: Date,
  isActive: () => boolean = () => true,
): Promise<ReconcileResult> {
  const { desired, skipped, overdueKeys } = computeDesiredNotifications({
    sources: await getReminderSources(db),
    now,
  });
  const base = {
    desired,
    skipped,
    scheduled: [] as string[],
    cancelled: [] as string[],
    failed: [] as string[],
    fullReschedule: false,
    at: now.toISOString(),
  };

  if (!adapter.isSupported) {
    return {
      ...base,
      status: 'unsupported',
      permission: 'unsupported',
      exactAlarm: 'not_applicable',
    };
  }

  await adapter.initialize();
  const [permission, exactAlarm] = await Promise.all([
    adapter.getPermissionState(),
    adapter.getExactAlarmState(),
  ]);

  const previousExact = await getMeta(db, META_EXACT_STATE);
  const exactChanged = previousExact !== null && previousExact !== exactAlarm;
  if (previousExact === 'granted' && exactAlarm === 'denied') {
    // Revoked after being granted: the hint is worth showing once more (screen spec S2).
    await setMeta(db, META_EXACT_HINT_DISMISSED, '0');
  }

  const actual = (await adapter.listScheduled())
    .map((entry) => entry.identifier)
    .filter((identifier) => identifier.startsWith(REMINDER_KEY_PREFIX));

  const granted = permission === 'granted';
  const wanted = granted ? desired : [];
  const wantedKeys = new Set(wanted.map((item) => item.key));
  // The library picks exact vs inexact at schedule time, so a changed grant needs a fresh schedule.
  // A pending key whose fire time has passed is only late (Android without the exact-alarm grant can
  // hold it for ~1h), not stale: leave it while the reminder and event still produce the same key.
  const overdue = granted ? new Set(overdueKeys) : new Set<string>();
  const toCancel = (exactChanged ? actual : actual.filter((key) => !wantedKeys.has(key))).filter(
    (key) => !overdue.has(key),
  );
  const keep = exactChanged ? new Set<string>() : new Set(actual);
  const toSchedule = wanted.filter((item) => !keep.has(item.key));

  for (const key of toCancel) {
    // Logout stops the reconciler; a run already in flight must not touch the OS afterwards.
    if (!isActive()) break;
    try {
      await adapter.cancel(key);
      base.cancelled.push(key);
    } catch {
      base.failed.push(key);
    }
  }
  const present = new Set([...keep].filter((key) => wantedKeys.has(key)));
  for (const item of toSchedule) {
    if (!isActive()) break;
    try {
      await adapter.schedule({
        key: item.key,
        title: item.title,
        body: item.body,
        fireAt: item.fireAt,
        data: dataOf(item),
      });
      base.scheduled.push(item.key);
      present.add(item.key);
    } catch {
      base.failed.push(item.key);
    }
  }

  if (isActive()) {
    const previousRows = new Map(
      (await getScheduledNotifications(db)).map((row) => [row.key, row.scheduled_at]),
    );
    const rows: ScheduledNotificationRow[] = wanted
      .filter((item) => present.has(item.key))
      .map((item) => ({
        key: item.key,
        reminder_id: item.reminderId,
        trip_id: item.tripId,
        fire_at: item.fireAt,
        title: item.title,
        body: item.body,
        scheduled_at: previousRows.get(item.key) ?? base.at,
      }));
    await replaceScheduledNotifications(db, rows);
    await setMeta(db, META_EXACT_STATE, exactAlarm);
  }

  return {
    ...base,
    status: granted ? 'ok' : 'no_permission',
    permission,
    exactAlarm,
    fullReschedule: exactChanged,
  };
}
