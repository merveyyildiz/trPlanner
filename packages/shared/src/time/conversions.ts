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
  // An ambiguous wall time (fall-back overlap) resolves to the EARLIER occurrence (ADR 0004).
  // TZDate alone picks by the device zone, so the earlier candidate is chosen explicitly.
  const [y, m, d, h, min] = parseDateParts(local);
  const wall = Date.UTC(y, m, d, h, min);
  const offsets = new Set([
    offsetMinutesAt(wall - MS_PER_DAY, tz),
    offsetMinutesAt(wall + MS_PER_DAY, tz),
  ]);
  const valid = [...offsets]
    .map((offset) => wall - offset * 60_000)
    .filter((ms) => offsetMinutesAt(ms, tz) * 60_000 === wall - ms)
    .sort((a, b) => a - b);
  const earliest = valid[0];
  if (earliest !== undefined) {
    return { instant: new Date(earliest).toISOString() as IsoInstant, wasAdjusted: false };
  }

  // Spring-forward gap: the time does not exist; TZDate moves it forward (02:30 -> 03:30).
  const instant = new Date(makeTZDate(local, tz).getTime()).toISOString() as IsoInstant;
  return { instant, wasAdjusted: fromInstant(instant, tz) !== local };
}

const MS_PER_DAY = 86_400_000;

function offsetMinutesAt(ms: number, tz: IanaZone): number {
  return -new TZDate(ms, tz).getTimezoneOffset();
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
