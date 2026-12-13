import type { ReminderSkipReason } from '@trplanner/shared';

import type { ScheduledNotificationRow } from '@/features/reminders/scheduled-repository';

// Pure part of the notification debug screen: compares the table projection with the OS list.

export interface ScheduledView {
  key: string;
  reminderId: string;
  title: string;
  fireAt: string;
  /** `OS'ta yok`: in the table but not pending in the OS. */
  flag: string | null;
}

export interface ClassifiedScheduled {
  scheduled: ScheduledView[];
  /** Pending in the OS under our prefix but unknown to the table. */
  unknownToTable: string[];
}

export function classifyScheduled(
  rows: readonly ScheduledNotificationRow[],
  osKeys: readonly string[],
): ClassifiedScheduled {
  const inOs = new Set(osKeys);
  const inTable = new Set(rows.map((row) => row.key));
  return {
    scheduled: rows.map((row) => ({
      key: row.key,
      reminderId: row.reminder_id,
      title: row.title,
      fireAt: row.fire_at,
      flag: inOs.has(row.key) ? null : "OS'ta yok",
    })),
    unknownToTable: osKeys.filter((key) => !inTable.has(key)),
  };
}

const SKIP_LABEL: Record<ReminderSkipReason, string> = {
  past: 'geçmiş',
  no_time: 'saat yok',
  idea: 'fikirlerde',
  over_limit: 'limit dışı',
  duplicate: 'yinelenen (aynı anda başka kayıt var)',
  disabled: 'kapalı',
  anchor_mismatch: 'bağlantı uyumsuz',
};

export function skipReasonLabel(reason: ReminderSkipReason): string {
  return SKIP_LABEL[reason];
}
