import { TZDate } from '@date-fns/tz';
import { addDays as dfAddDays, differenceInMinutes, format } from 'date-fns';
import type { IanaZone, IsoDate, IsoInstant, LocalDateTime } from '../branded-types.js';
import { isIsoDate } from '../branded-types.js';

function parseDateParts(local: LocalDateTime): [number, number, number, number, number] {
  const [datePart, timePart] = local.split('T') as [string, string];
  const [y, m, d] = datePart.split('-').map(Number) as [number, number, number];
  const [h, min] = timePart.split(':').map(Number) as [number, number];
  return [y, m - 1, d, h, min];
}

function makeTZDate(local: LocalDateTime, tz: IanaZone): TZDate {
  const [y, m, d, h, min] = parseDateParts(local);
  return new TZDate(y, m, d, h, min, 0, 0, tz);
}

/**
 * Convert a wall-clock local datetime + IANA zone to a UTC instant.
 * DST gaps are resolved forward (02:30 → 03:30 in spring-forward).
 * Returns { instant, wasAdjusted } so the UI can show a notice.
 */
export function toInstant(
  local: LocalDateTime,
  tz: IanaZone,
): { instant: IsoInstant; wasAdjusted: boolean } {
  const tzDate = makeTZDate(local, tz);
  const instant = tzDate.toISOString() as IsoInstant;

  const roundTrip = fromInstant(instant, tz);
  const wasAdjusted = roundTrip !== local;

  return { instant, wasAdjusted };
}

/**
 * Convert a UTC instant to a wall-clock local datetime in the given zone.
 */
export function fromInstant(instant: IsoInstant, tz: IanaZone): LocalDateTime {
  const utcDate = new Date(instant);
  const tzDate = new TZDate(
    utcDate.getUTCFullYear(),
    utcDate.getUTCMonth(),
    utcDate.getUTCDate(),
    utcDate.getUTCHours(),
    utcDate.getUTCMinutes(),
    utcDate.getUTCSeconds(),
    utcDate.getUTCMilliseconds(),
    'UTC',
  );
  const inZone = new TZDate(tzDate.getTime(), tz);
  return format(inZone, "yyyy-MM-dd'T'HH:mm") as LocalDateTime;
}

/**
 * Compute duration in minutes between two wall-clock + zone pairs.
 * Works correctly across timezone boundaries (e.g. flights).
 */
export function durationMinutes(
  startLocal: LocalDateTime,
  startTz: IanaZone,
  endLocal: LocalDateTime,
  endTz: IanaZone,
): number {
  const startDate = makeTZDate(startLocal, startTz);
  const endDate = makeTZDate(endLocal, endTz);
  return differenceInMinutes(endDate, startDate);
}

/**
 * Get today's date in the given timezone.
 */
export function todayIn(tz: IanaZone): IsoDate {
  const now = new TZDate(Date.now(), tz);
  return format(now, 'yyyy-MM-dd') as IsoDate;
}

/**
 * Add days to a calendar date. Pure date arithmetic, no timezone involved.
 */
export function addDays(date: IsoDate, days: number): IsoDate {
  if (!isIsoDate(date)) {
    throw new Error(`Invalid IsoDate: ${date}`);
  }
  const d = new Date(date + 'T12:00:00Z');
  const result = dfAddDays(d, days);
  return format(result, 'yyyy-MM-dd') as IsoDate;
}
