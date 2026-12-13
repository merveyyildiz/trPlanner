import type { IsoInstant } from '../branded-types.js';
import type { ReminderAnchor } from '../contracts/reminders.js';
import { buildReminderContent } from './content.js';
import { reminderFireAt, resolveReminderEvent, type ReminderInactiveReason } from './fire-time.js';
import { reminderKey } from './key.js';
import type { ReminderSource } from './types.js';

/** iOS keeps at most 64 pending local notifications; 50 leaves headroom (ADR 0020). */
export const DESIRED_NOTIFICATIONS_LIMIT = 50;

export interface DesiredNotification {
  key: string;
  reminderId: string;
  tripId: string;
  targetType: 'item' | 'stay';
  targetId: string;
  anchor: ReminderAnchor;
  fireAt: IsoInstant;
  title: string;
  body: string;
}

export type ReminderSkipReason =
  ReminderInactiveReason | 'disabled' | 'past' | 'duplicate' | 'over_limit';

export interface ReminderSkip {
  reminderId: string;
  reason: ReminderSkipReason;
}

export interface DesiredNotifications {
  desired: DesiredNotification[];
  /** Why each reminder that is not in `desired` is not scheduled (for the dev debug list). */
  skipped: ReminderSkip[];
  /**
   * Keys of live, enabled reminders whose fire time has passed (`fireAt <= now`). They are not
   * scheduled again, but an OS notification still pending under one of these keys must not be
   * cancelled: the OS may simply be late (Android without the exact-alarm grant).
   */
  overdueKeys: string[];
}

export interface ComputeDesiredInput {
  /** Reminders whose own row, target and trip are live; the caller filters deleted rows. */
  sources: readonly ReminderSource[];
  /** Injected clock: nothing here reads the current time or the device zone. */
  now: Date;
  limit?: number;
}

/**
 * The set of OS notifications that should exist right now (ADR 0021 Part 5):
 * drop disabled and inactive reminders, drop fireAt <= now, collapse identical (target, fireAt)
 * keeping the smallest reminder id, sort by (fireAt, key) and keep the nearest `limit`.
 */
export function computeDesiredNotifications(input: ComputeDesiredInput): DesiredNotifications {
  const limit = input.limit ?? DESIRED_NOTIFICATIONS_LIMIT;
  const nowMs = input.now.getTime();
  const skipped: ReminderSkip[] = [];
  const candidates: DesiredNotification[] = [];
  const overdueKeys: string[] = [];

  for (const source of input.sources) {
    const { reminder } = source;
    if (!reminder.enabled) {
      skipped.push({ reminderId: reminder.id, reason: 'disabled' });
      continue;
    }
    const resolved = resolveReminderEvent(
      'stay' in source ? { type: 'stay', stay: source.stay } : { type: 'item', item: source.item },
      reminder.anchor,
    );
    if (!resolved.ok) {
      skipped.push({ reminderId: reminder.id, reason: resolved.reason });
      continue;
    }
    const fireAt = reminderFireAt(resolved.event, reminder.offset_minutes);
    const content = buildReminderContent(source, resolved.event, fireAt);
    const key = reminderKey(reminder.id, fireAt, content);
    if (Date.parse(fireAt) <= nowMs) {
      // Android may hold an inexact alarm for up to ~1h after its fire time. The OS copy is still
      // valid until the reminder or its event changes (then the key changes), so callers keep it.
      overdueKeys.push(key);
      skipped.push({ reminderId: reminder.id, reason: 'past' });
      continue;
    }
    candidates.push({
      key,
      reminderId: reminder.id,
      tripId: reminder.trip_id,
      targetType: 'stay' in source ? 'stay' : 'item',
      targetId: 'stay' in source ? source.stay.id : source.item.id,
      anchor: reminder.anchor,
      fireAt,
      title: content.title,
      body: content.body,
    });
  }

  // Two offline devices can add the same preset; one OS notification is enough. Both rows stay.
  const byTargetAndTime = new Map<string, DesiredNotification>();
  for (const candidate of [...candidates].sort((a, b) => compareText(a.reminderId, b.reminderId))) {
    const slot = `${candidate.targetType}:${candidate.targetId}:${Date.parse(candidate.fireAt)}`;
    if (byTargetAndTime.has(slot)) {
      skipped.push({ reminderId: candidate.reminderId, reason: 'duplicate' });
    } else {
      byTargetAndTime.set(slot, candidate);
    }
  }

  const ordered = [...byTargetAndTime.values()].sort(
    (a, b) => Date.parse(a.fireAt) - Date.parse(b.fireAt) || compareText(a.key, b.key),
  );
  for (const dropped of ordered.slice(limit)) {
    skipped.push({ reminderId: dropped.reminderId, reason: 'over_limit' });
  }
  return { desired: ordered.slice(0, limit), skipped, overdueKeys };
}

// Code-unit order, never locale-dependent: the result must be identical on every device.
function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
