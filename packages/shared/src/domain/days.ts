import { addDays, differenceInCalendarDays, formatISO, parseISO } from 'date-fns';
import type { IanaZone, IsoDate } from '../branded-types.js';

export type { IanaZone, IsoDate };

export interface DaySpec {
  date: IsoDate;
  timezone: IanaZone;
}

// Calendar dates carry no zone. parseISO of a date-only string yields local midnight and
// addDays/differenceInCalendarDays work on calendar days, so DST never shifts the result.
function toDate(date: IsoDate): Date {
  return parseISO(date);
}

function toIsoDate(date: Date): IsoDate {
  return formatISO(date, { representation: 'date' }) as IsoDate;
}

/** Every calendar date from start to end inclusive, each with the given default timezone. */
export function generateDays(
  startDate: IsoDate,
  endDate: IsoDate,
  defaultTimezone: IanaZone,
): DaySpec[] {
  const start = toDate(startDate);
  const total = differenceInCalendarDays(toDate(endDate), start) + 1;
  if (total < 1) return [];
  return Array.from({ length: total }, (_, offset) => ({
    date: toIsoDate(addDays(start, offset)),
    timezone: defaultTimezone,
  }));
}

export interface DayChanges {
  daysToAdd: IsoDate[];
  daysToRemove: IsoDate[];
}

/**
 * Which dates must be created or removed when a trip's range changes. Existing days inside the
 * new range are never touched, so their titles, zones and items survive. Removal is only a
 * proposal: the caller must ask the user what to do with items on removed days.
 */
export function computeDayChanges(
  existingDays: readonly IsoDate[],
  newStart: IsoDate,
  newEnd: IsoDate,
): DayChanges {
  const wanted = generateDays(newStart, newEnd, 'UTC' as IanaZone).map((d) => d.date);
  const wantedSet = new Set<string>(wanted);
  const existingSet = new Set<string>(existingDays);
  return {
    daysToAdd: wanted.filter((date) => !existingSet.has(date)),
    daysToRemove: [...existingSet].filter((date) => !wantedSet.has(date)).sort() as IsoDate[],
  };
}
