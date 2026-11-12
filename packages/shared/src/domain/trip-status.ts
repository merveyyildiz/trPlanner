import { TZDate } from '@date-fns/tz';
import { formatISO } from 'date-fns';
import type { IanaZone, IsoDate } from '../branded-types.js';

export type TripStatus = 'upcoming' | 'ongoing' | 'past' | 'undated';

/** Today's calendar date in the given IANA zone; `now` is injectable for tests. */
export function todayIn(timezone: IanaZone, now: Date = new Date()): IsoDate {
  return formatISO(new TZDate(now.getTime(), timezone), { representation: 'date' }) as IsoDate;
}

// ISO dates compare correctly as strings, which avoids any Date/timezone construction.
export function tripStatus(
  startDate: IsoDate | null,
  endDate: IsoDate | null,
  primaryTimezone: IanaZone,
  now: Date = new Date(),
): TripStatus {
  if (startDate === null || endDate === null) return 'undated';
  const today = todayIn(primaryTimezone, now);
  if (today < startDate) return 'upcoming';
  if (today > endDate) return 'past';
  return 'ongoing';
}
