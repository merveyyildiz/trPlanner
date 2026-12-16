import { todayIn, type IanaZone, type TripStatus } from '@trplanner/shared';

import { statusOf } from './trip-status';

export type TripFilter = 'all' | 'ongoing' | 'upcoming' | 'past';

export const TRIP_FILTERS: readonly { key: TripFilter; label: string }[] = [
  { key: 'all', label: 'Tümü' },
  { key: 'ongoing', label: 'Devam Ediyor' },
  { key: 'upcoming', label: 'Yaklaşan' },
  { key: 'past', label: 'Tamamlanan' },
];

type DatedTrip = {
  start_date: string | null;
  end_date: string | null;
  primary_timezone: string;
};

/** Whole calendar days from `from` to `to` (YYYY-MM-DD), in UTC so no zone can shift the count. */
export function daysBetween(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

/** Trip length in days, both ends included; null when undated. */
export function tripLengthDays(trip: DatedTrip): number | null {
  if (trip.start_date === null || trip.end_date === null) return null;
  return daysBetween(trip.start_date, trip.end_date) + 1;
}

/**
 * The small pill on a card: which day an ongoing trip is on, or how long until an upcoming one.
 * Judged in the trip's own zone, like the status itself.
 */
export function tripProgressLabel(
  trip: DatedTrip,
  now: Date = new Date(),
  status: TripStatus = statusOf(trip, now),
): string | null {
  if (trip.start_date === null) return null;
  const today = todayIn(trip.primary_timezone as IanaZone, now);
  if (status === 'ongoing') return `${daysBetween(trip.start_date, today) + 1}. gün`;
  if (status === 'upcoming') return `${daysBetween(today, trip.start_date)} gün kaldı`;
  return null;
}

export function filterTrips<T extends DatedTrip>(
  trips: readonly T[],
  filter: TripFilter,
  now: Date = new Date(),
): T[] {
  if (filter === 'all') return [...trips];
  return trips.filter((trip) => statusOf(trip, now) === filter);
}
