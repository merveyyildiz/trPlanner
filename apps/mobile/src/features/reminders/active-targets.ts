import { reminderFireAt, resolveReminderEvent, type ReminderSource } from '@trplanner/shared';

import { activeReminderKey } from './types';

function isActive(source: ReminderSource, now: Date): boolean {
  if (!source.reminder.enabled) return false;
  const resolved = resolveReminderEvent(
    'stay' in source ? { type: 'stay', stay: source.stay } : { type: 'item', item: source.item },
    source.reminder.anchor,
  );
  if (!resolved.ok) return false;
  return Date.parse(reminderFireAt(resolved.event, source.reminder.offset_minutes)) > now.getTime();
}

/** Pure part of the timeline bell: keys (see `activeReminderKey`) of rows with an active reminder. */
export function activeKeysOf(
  sources: readonly ReminderSource[],
  dayDate: string,
  now: Date,
): Set<string> {
  const keys = new Set<string>();
  for (const source of sources) {
    if (!isActive(source, now)) continue;
    if ('stay' in source) {
      const { stay, reminder } = source;
      // A stay shows its check-in marker on the check-in day and its check-out marker on that day.
      const date = reminder.anchor === 'check_in' ? stay.check_in_date : stay.check_out_date;
      if (date !== dayDate) continue;
      keys.add(activeReminderKey('stay', stay.id, reminder.anchor));
    } else {
      keys.add(activeReminderKey('item', source.item.id, 'start'));
    }
  }
  return keys;
}
