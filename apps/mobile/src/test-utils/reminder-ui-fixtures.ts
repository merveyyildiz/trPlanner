import type { Stay } from '@/features/stays/types';
import type { Reminder } from '@/features/reminders/types';

// Plain-object fixtures for the reminder UI tests that do not need a database.

export function makeStay(overrides: Partial<Stay> = {}): Stay {
  return {
    id: 'stay-1',
    trip_id: 'trip-1',
    name: 'Hotel Astoria',
    address: null,
    timezone: 'Europe/Budapest',
    check_in_date: '2099-05-12',
    check_in_time: '15:00',
    check_out_date: '2099-05-14',
    check_out_time: '11:00',
    booking_ref: null,
    booking_url: null,
    cost_minor: null,
    cost_currency: null,
    version: 1,
    server_seq: 1,
    created_at: '2099-01-01T00:00:00.000Z',
    updated_at: '2099-01-01T00:00:00.000Z',
    deleted_at: null,
    ...overrides,
  };
}

export function makeReminder(overrides: Partial<Reminder> = {}): Reminder {
  return {
    id: 'rem-1',
    trip_id: 'trip-1',
    item_id: 'item-1',
    stay_id: null,
    anchor: 'start',
    offset_minutes: 180,
    enabled: true,
    version: 1,
    server_seq: 1,
    created_at: '2099-01-01T00:00:00.000Z',
    updated_at: '2099-01-01T00:00:00.000Z',
    deleted_at: null,
    ...overrides,
  };
}
