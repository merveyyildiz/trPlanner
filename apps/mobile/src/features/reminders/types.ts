import { z } from 'zod';
import { ReminderWire, type ReminderAnchor } from '@trplanner/shared';

// SQLite has no boolean: `enabled` is stored as 0/1. The row schema accepts both forms, so the same
// schema validates pull pages (boolean) and raw SQLite reads (0/1); the type is the wire row.
export const ReminderRowSchema = ReminderWire.extend({
  enabled: z.preprocess((value) => (value === 0 || value === 1 ? value === 1 : value), z.boolean()),
});
export type Reminder = ReminderWire;

/** What reminders hang off. A stay's check-in and check-out reminders share one target. */
export type ReminderTarget = { kind: 'item'; itemId: string } | { kind: 'stay'; stayId: string };

export function reminderTargetOf(reminder: Pick<Reminder, 'item_id' | 'stay_id'>): ReminderTarget {
  // The DB CHECK guarantees exactly one is set; an item wins on corrupt data.
  if (reminder.item_id !== null) return { kind: 'item', itemId: reminder.item_id };
  return { kind: 'stay', stayId: reminder.stay_id ?? '' };
}

export function reminderTargetKey(target: ReminderTarget): string {
  switch (target.kind) {
    case 'item':
      return `item:${target.itemId}`;
    case 'stay':
      return `stay:${target.stayId}`;
    default: {
      const unreachable: never = target;
      return unreachable;
    }
  }
}

/**
 * Key of one timeline row's reminder marker: an item (its start) or one anchor of a stay. The
 * timeline bell checks membership of this key in `useActiveReminderTargets`.
 */
export function activeReminderKey(
  targetType: 'item' | 'stay',
  targetId: string,
  anchor: ReminderAnchor,
): string {
  return targetType === 'item' ? `item:${targetId}` : `stay:${targetId}:${anchor}`;
}
