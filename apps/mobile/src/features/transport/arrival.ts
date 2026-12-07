import type { IanaZone, IsoDate, LocalDateTime } from '@trplanner/shared';
import { addDays, toInstant } from '@trplanner/shared/time';

// Pure helpers for the transport form's "arrival date" chip row. The arrival date is never typed:
// it is the departure date plus a small offset (-1 / same day / +1 / +2), turned into a local
// datetime here.

export const ARRIVAL_OFFSETS = [-1, 0, 1, 2] as const;
export type ArrivalOffset = (typeof ARRIVAL_OFFSETS)[number];

export const ARRIVAL_BEFORE_DEPARTURE_MESSAGE =
  'Varış kalkıştan önce olamaz. Tarihi ya da saati kontrol et.';

export function arrivalLocalFor(departureDate: string, offset: number, time: string): string {
  return `${addDays(departureDate as IsoDate, offset)}T${time}`;
}

/** Whole calendar days from `from` to `to` (both `YYYY-MM-DD`); date-only math, no timezones. */
export function dayOffsetBetween(from: string, to: string): number {
  const utc = (date: string): number => {
    const [y, m, d] = date.split('-').map(Number) as [number, number, number];
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((utc(to) - utc(from)) / 86_400_000);
}

function ms(local: string, tz: string): number {
  return Date.parse(toInstant(local as LocalDateTime, tz as IanaZone).instant);
}

/** Elapsed minutes between two wall-clock times in their own zones (instants, never local math). */
export function elapsedMinutes(
  departureLocal: string,
  departureTz: string,
  arrivalLocal: string,
  arrivalTz: string,
): number {
  return Math.round((ms(arrivalLocal, arrivalTz) - ms(departureLocal, departureTz)) / 60_000);
}

/**
 * The offset that gives the shortest non-negative duration across the two zones (a form default,
 * never applied silently). `-1` is only ever chosen by the user, so it is not a candidate here.
 * Westbound flights are why this is not just 0: London 10:00 -> New York 12:30 is +0 locally but
 * 7.5 h, while Istanbul 22:30 -> Budapest 00:10 is +1 locally and 1 h 40 m.
 */
export function defaultArrivalOffset(
  departureLocal: string,
  departureTz: string,
  arrivalTime: string,
  arrivalTz: string,
): ArrivalOffset {
  const date = departureLocal.slice(0, 10);
  let best: ArrivalOffset = 0;
  let bestMinutes = Number.POSITIVE_INFINITY;
  for (const offset of [0, 1, 2] as const) {
    const minutes = elapsedMinutes(
      departureLocal,
      departureTz,
      arrivalLocalFor(date, offset, arrivalTime),
      arrivalTz,
    );
    if (minutes >= 0 && minutes < bestMinutes) {
      best = offset;
      bestMinutes = minutes;
    }
  }
  return best;
}

/** True when the arrival INSTANT is before the departure instant (the only invalid order). */
export function arrivesBeforeDeparture(
  departureLocal: string,
  departureTz: string,
  arrivalLocal: string,
  arrivalTz: string,
): boolean {
  return elapsedMinutes(departureLocal, departureTz, arrivalLocal, arrivalTz) < 0;
}
