import type { ItineraryItem } from '@/features/itinerary/types';
import type { TripDay } from '@/features/trips/trip-types';

// Plain-object fixtures for component tests (no database).

export const ROME = 'Europe/Rome';

export function makeItem(overrides: Partial<ItineraryItem> & { id: string }): ItineraryItem {
  return {
    trip_id: 'trip-1',
    day_id: 'day-1',
    kind: 'activity',
    title: overrides.id,
    description: null,
    start_local: null,
    start_tz: null,
    end_local: null,
    end_tz: null,
    duration_minutes: null,
    location_text: null,
    cost_minor: null,
    cost_currency: null,
    booking_ref: null,
    booking_url: null,
    sort_key: `a-${overrides.id}`,
    version: 1,
    server_seq: 1,
    created_at: '2026-05-01T00:00:00.000Z',
    updated_at: '2026-05-01T00:00:00.000Z',
    deleted_at: null,
    ...overrides,
  };
}

/** Timed in Rome on 2026-05-01. */
export function timed(
  id: string,
  start: string,
  extra: Partial<ItineraryItem> = {},
): ItineraryItem {
  return makeItem({
    id,
    start_local: `2026-05-01T${start}`,
    start_tz: ROME,
    ...extra,
  });
}

export function makeDay(id: string, date: string): TripDay {
  return {
    id,
    trip_id: 'trip-1',
    date,
    timezone: ROME,
    title: null,
    destination_id: null,
    version: 1,
    server_seq: 1,
    created_at: '2026-05-01T00:00:00.000Z',
    updated_at: '2026-05-01T00:00:00.000Z',
    deleted_at: null,
  };
}
