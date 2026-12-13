import type { IanaZone, IsoInstant, LocalDateTime } from '../branded-types.js';
import { isIanaZone, isLocalDateTime } from '../branded-types.js';
import type { ReminderAnchor } from '../contracts/reminders.js';
import { toInstant } from '../time/conversions.js';
import type { ReminderItemLike, ReminderStayLike } from './types.js';

export interface ReminderEvent {
  local: LocalDateTime;
  tz: IanaZone;
}

export type ReminderInactiveReason = 'no_time' | 'idea' | 'anchor_mismatch';

export type ResolvedReminderEvent =
  { ok: true; event: ReminderEvent } | { ok: false; reason: ReminderInactiveReason };

type EventTarget =
  | { type: 'item'; item: Pick<ReminderItemLike, 'day_id' | 'start_local' | 'start_tz'> }
  | { type: 'stay'; stay: ReminderStayLike };

/**
 * The wall-clock time of the target's anchor (ADR 0021 Part 5), or why there is none. An item that
 * is an idea (no day) or has no start time, and a stay without the requested time, are inactive:
 * the reminder row is kept but nothing is scheduled.
 */
export function resolveReminderEvent(
  target: EventTarget,
  anchor: ReminderAnchor,
): ResolvedReminderEvent {
  if (target.type === 'item') {
    if (anchor !== 'start') return { ok: false, reason: 'anchor_mismatch' };
    const { day_id, start_local, start_tz } = target.item;
    if (day_id === null) return { ok: false, reason: 'idea' };
    return toEvent(start_local, start_tz);
  }
  if (anchor === 'start') return { ok: false, reason: 'anchor_mismatch' };
  const { stay } = target;
  const date = anchor === 'check_in' ? stay.check_in_date : stay.check_out_date;
  const time = anchor === 'check_in' ? stay.check_in_time : stay.check_out_time;
  if (time === null) return { ok: false, reason: 'no_time' };
  return toEvent(`${date}T${time}`, stay.timezone);
}

function toEvent(local: string | null, tz: string | null): ResolvedReminderEvent {
  if (local === null || tz === null) return { ok: false, reason: 'no_time' };
  // Corrupt stored values are inactive rather than an exception inside a scheduling loop.
  if (!isLocalDateTime(local) || !isIanaZone(tz)) return { ok: false, reason: 'no_time' };
  return { ok: true, event: { local, tz } };
}

/**
 * When the reminder should fire: the event instant minus the offset in REAL minutes (ADR 0021).
 * "1 gün önce" across a DST change is therefore exactly 24 elapsed hours, which can be one wall-clock
 * hour off the same time the day before. DST gap/overlap of the event itself follow ADR 0004
 * (`toInstant`: gap resolves forward, overlap to the earlier occurrence). Never reads the device zone.
 */
export function reminderFireAt(event: ReminderEvent, offsetMinutes: number): IsoInstant {
  const eventMs = Date.parse(toInstant(event.local, event.tz).instant);
  return new Date(eventMs - offsetMinutes * 60_000).toISOString() as IsoInstant;
}
