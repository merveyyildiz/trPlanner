import { tripStatus, type IanaZone, type IsoDate, type TripStatus } from '@trplanner/shared';

export function statusOf(
  trip: { start_date: string | null; end_date: string | null; primary_timezone: string },
  now: Date = new Date(),
): TripStatus {
  // "Upcoming/ongoing/past" is judged in the trip's own timezone, never the device's.
  return tripStatus(
    trip.start_date as IsoDate | null,
    trip.end_date as IsoDate | null,
    trip.primary_timezone as IanaZone,
    now,
  );
}
