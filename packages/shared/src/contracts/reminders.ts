import { z } from 'zod';

// ADR 0021. A reminder is an offset from one timed event of one target: an itinerary item (its
// start; for a transport leg that is the departure) or a stay (check-in or check-out). Exactly one
// of item_id / stay_id is set and `anchor` says which time of the target. Target and anchor are
// immutable after create (change = delete + create). OFFSET ONLY: there are no absolute-time
// reminders, so a reminder always follows its event when the event moves.

export const REMINDER_ANCHORS = ['start', 'check_in', 'check_out'] as const;
export const ReminderAnchor = z.enum(REMINDER_ANCHORS);
export type ReminderAnchor = z.infer<typeof ReminderAnchor>;

/** 0 = at the event time; the maximum is 7 days (same ceiling as the item duration field). */
export const REMINDER_OFFSET_MIN = 0;
export const REMINDER_OFFSET_MAX = 10_080;

/**
 * Device UI rule only: the editor stops offering "add" at this many live reminders per target (a
 * stay's check-in and check-out reminders count together). The
 * server never counts (two offline devices could both stay under the limit and exceed it together,
 * and a permanently rejected mutation would lose the user's reminder).
 */
export const REMINDERS_PER_TARGET_MAX = 5;

export interface ReminderTarget {
  item_id: string | null;
  stay_id: string | null;
  anchor: ReminderAnchor;
}

/**
 * First violated target rule, or null. Mirrors the DB CHECKs `reminders_single_target_check`
 * (exactly one of item_id/stay_id) and `reminders_anchor_check` (item -> start, stay -> check_in
 * or check_out), so a bad push is a validation error and never a database error.
 */
export function reminderTargetIssue(t: ReminderTarget): string | null {
  const set = [t.item_id, t.stay_id].filter((v) => v !== null).length;
  if (set !== 1) return 'a reminder must target exactly one of item_id, stay_id';
  if (t.item_id !== null && t.anchor !== 'start') return 'an item reminder must use anchor start';
  if (t.stay_id !== null && t.anchor === 'start') {
    return 'a stay reminder must use anchor check_in or check_out';
  }
  return null;
}

const OffsetField = z.number().int().min(REMINDER_OFFSET_MIN).max(REMINDER_OFFSET_MAX);

export const ReminderCreatePatch = z
  .strictObject({
    trip_id: z.uuid(),
    item_id: z.uuid().nullable().default(null),
    stay_id: z.uuid().nullable().default(null),
    anchor: ReminderAnchor,
    offset_minutes: OffsetField,
    enabled: z.boolean().default(true),
  })
  .superRefine((v, ctx) => {
    const issue = reminderTargetIssue(v);
    if (issue) ctx.addIssue({ code: 'custom', message: issue, path: ['item_id'] });
  });
export type ReminderCreatePatch = z.infer<typeof ReminderCreatePatch>;

// Target and anchor are not editable.
export const ReminderUpdatePatch = z.strictObject({
  offset_minutes: OffsetField.optional(),
  enabled: z.boolean().optional(),
});
export type ReminderUpdatePatch = z.infer<typeof ReminderUpdatePatch>;

export const ReminderWire = z.object({
  id: z.string(),
  trip_id: z.string(),
  item_id: z.string().nullable(),
  stay_id: z.string().nullable(),
  anchor: ReminderAnchor,
  offset_minutes: z.number().int(),
  enabled: z.boolean(),
  version: z.number().int(),
  server_seq: z.number().int(),
  created_at: z.string(),
  updated_at: z.string(),
  deleted_at: z.string().nullable(),
});
export type ReminderWire = z.infer<typeof ReminderWire>;
