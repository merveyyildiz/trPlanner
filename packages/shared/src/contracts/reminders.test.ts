import { describe, expect, it } from 'vitest';
import {
  REMINDERS_PER_TARGET_MAX,
  REMINDER_OFFSET_MAX,
  ReminderCreatePatch,
  ReminderUpdatePatch,
  reminderTargetIssue,
} from './reminders.js';
import { SYNC_ENTITIES_PUSH_ORDER, SYNC_ENTITY_REGISTRY } from './sync.js';

const TRIP = '019b0000-0000-7000-8000-000000000001';
const ITEM = '019b0000-0000-7000-8000-000000000002';
const STAY = '019b0000-0000-7000-8000-000000000003';

const itemReminder = { trip_id: TRIP, item_id: ITEM, anchor: 'start', offset_minutes: 180 };
const stayReminder = { trip_id: TRIP, stay_id: STAY, anchor: 'check_in', offset_minutes: 60 };

describe('ReminderCreatePatch', () => {
  it('accepts an item and a stay reminder and applies defaults', () => {
    expect(ReminderCreatePatch.parse(itemReminder)).toEqual({
      ...itemReminder,
      stay_id: null,
      enabled: true,
    });
    expect(ReminderCreatePatch.parse({ ...stayReminder, anchor: 'check_out' })).toMatchObject({
      item_id: null,
      stay_id: STAY,
      anchor: 'check_out',
    });
  });

  it('accepts the offset bounds 0 and 10080', () => {
    expect(ReminderCreatePatch.safeParse({ ...itemReminder, offset_minutes: 0 }).success).toBe(
      true,
    );
    expect(
      ReminderCreatePatch.safeParse({ ...itemReminder, offset_minutes: REMINDER_OFFSET_MAX })
        .success,
    ).toBe(true);
  });

  it.each([
    ['both targets', { ...itemReminder, stay_id: STAY }],
    ['no target', { trip_id: TRIP, anchor: 'start', offset_minutes: 5 }],
    ['an item with a stay anchor', { ...itemReminder, anchor: 'check_in' }],
    ['a stay with the start anchor', { ...stayReminder, anchor: 'start' }],
    ['an unknown anchor', { ...itemReminder, anchor: 'arrival' }],
    ['a negative offset', { ...itemReminder, offset_minutes: -1 }],
    ['an offset over 7 days', { ...itemReminder, offset_minutes: REMINDER_OFFSET_MAX + 1 }],
    ['a fractional offset', { ...itemReminder, offset_minutes: 1.5 }],
    ['a string offset', { ...itemReminder, offset_minutes: '30' }],
    ['an absolute time field', { ...itemReminder, absolute_local: '2026-05-10T09:00' }],
    ['a non-boolean enabled', { ...itemReminder, enabled: 'yes' }],
    ['a malformed target id', { ...itemReminder, item_id: 'nope' }],
    ['a missing trip', { item_id: ITEM, anchor: 'start', offset_minutes: 5 }],
  ])('rejects %s', (_name, patch) => {
    expect(ReminderCreatePatch.safeParse(patch).success).toBe(false);
  });
});

describe('ReminderUpdatePatch', () => {
  it('accepts offset and enabled only', () => {
    expect(ReminderUpdatePatch.safeParse({ offset_minutes: 30 }).success).toBe(true);
    expect(ReminderUpdatePatch.safeParse({ enabled: false }).success).toBe(true);
  });

  it.each([
    ['a target change', { item_id: ITEM }],
    ['an anchor change', { anchor: 'start' }],
    ['an out-of-range offset', { offset_minutes: 10_081 }],
    ['a negative offset', { offset_minutes: -5 }],
  ])('rejects %s', (_name, patch) => {
    expect(ReminderUpdatePatch.safeParse(patch).success).toBe(false);
  });
});

describe('reminderTargetIssue and registry', () => {
  it('mirrors the database CHECKs', () => {
    expect(reminderTargetIssue({ item_id: ITEM, stay_id: null, anchor: 'start' })).toBeNull();
    expect(reminderTargetIssue({ item_id: null, stay_id: STAY, anchor: 'check_out' })).toBeNull();
    expect(reminderTargetIssue({ item_id: ITEM, stay_id: STAY, anchor: 'start' })).not.toBeNull();
    expect(reminderTargetIssue({ item_id: null, stay_id: null, anchor: 'start' })).not.toBeNull();
    expect(
      reminderTargetIssue({ item_id: ITEM, stay_id: null, anchor: 'check_in' }),
    ).not.toBeNull();
    expect(reminderTargetIssue({ item_id: null, stay_id: STAY, anchor: 'start' })).not.toBeNull();
  });

  it('registers reminders after all three parents', () => {
    expect(SYNC_ENTITY_REGISTRY.reminders.parents).toEqual(['trips', 'itinerary_items', 'stays']);
    const at = SYNC_ENTITIES_PUSH_ORDER.indexOf('reminders');
    for (const parent of SYNC_ENTITY_REGISTRY.reminders.parents) {
      expect(SYNC_ENTITIES_PUSH_ORDER.indexOf(parent as 'trips')).toBeLessThan(at);
    }
  });

  it('exports the device-side per-target limit', () => {
    expect(REMINDERS_PER_TARGET_MAX).toBe(5);
  });
});
