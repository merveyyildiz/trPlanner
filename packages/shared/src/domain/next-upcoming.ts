import type { IanaZone, IsoDate, IsoInstant, LocalDateTime } from '../branded-types.js';
import { fromInstant, toInstant } from '../time/conversions.js';
import { dayDelta } from './itinerary.js';
import { todayIn } from './trip-status.js';

// Overview "Sıradaki" (UX spec S10). Pure: everything is compared as INSTANTS built from each
// event's own zone, and `now` is an instant, so the result is identical in any device zone and
// works offline. Untimed items and untimed stay events have no "when" and are never candidates;
// arrivals are not candidates either (they belong to the in-progress state). Ordering here is
// presentation only and never touches stored order (AGENTS rule 2).

export interface UpcomingItem {
  id: string;
  kind: string;
  title: string;
  start_local: string | null;
  start_tz: string | null;
  end_local: string | null;
  end_tz: string | null;
  deleted_at?: string | null;
}

export interface UpcomingStay {
  id: string;
  name: string;
  timezone: string;
  check_in_date: string;
  check_in_time: string | null;
  check_out_date: string;
  check_out_time: string | null;
  deleted_at?: string | null;
}

export type UpcomingSource = 'item' | 'stay_check_in' | 'stay_check_out';

export interface UpcomingEvent {
  source: UpcomingSource;
  /** Item id, or stay id for stay events. */
  id: string;
  /** Stable key, unique per event (a stay yields two). */
  key: string;
  title: string;
  /** Item kind for items; null for stay events. */
  itemKind: string | null;
  instant: IsoInstant;
  /** Wall clock in the event's own zone. */
  local: LocalDateTime;
  tz: IanaZone;
  /** Calendar date of `local` (the event zone's date), the input for `relativeDay`. */
  date: IsoDate;
  /** Whole minutes from now to the event, rounded down. */
  minutesUntil: number;
}

export interface InProgressTransport {
  itemId: string;
  title: string;
  departure: IsoInstant;
  arrival: IsoInstant;
  arrivalLocal: LocalDateTime;
  arrivalTz: IanaZone;
  /** Whole minutes until arrival, rounded up (never 0 while in progress). */
  minutesRemaining: number;
}

export interface NextUpcoming {
  inProgress: InProgressTransport[];
  upcoming: UpcomingEvent[];
}

const MS_PER_MINUTE = 60_000;

function instantOf(local: string, tz: string): IsoInstant {
  return toInstant(local as LocalDateTime, tz as IanaZone).instant;
}

function isLive(row: { deleted_at?: string | null }): boolean {
  return (row.deleted_at ?? null) === null;
}

function eventFor(
  base: Pick<UpcomingEvent, 'source' | 'id' | 'key' | 'title' | 'itemKind'>,
  instant: IsoInstant,
  tz: string,
  nowMs: number,
): UpcomingEvent {
  const local = fromInstant(instant, tz as IanaZone);
  return {
    ...base,
    instant,
    local,
    tz: tz as IanaZone,
    date: local.slice(0, 10) as IsoDate,
    minutesUntil: Math.floor((Date.parse(instant) - nowMs) / MS_PER_MINUTE),
  };
}

/**
 * In-progress transports (depart <= now < arrive) first, then the next `limit` (default 3) timed
 * events strictly after `now`, ordered by instant (ties by key). A DST gap time resolves forward
 * and an overlap time to the earlier occurrence, like every other time in the app.
 */
export function nextUpcoming(
  input: { items: readonly UpcomingItem[]; stays: readonly UpcomingStay[]; now: Date },
  limit = 3,
): NextUpcoming {
  const nowMs = input.now.getTime();
  const inProgress: InProgressTransport[] = [];
  const candidates: UpcomingEvent[] = [];

  for (const item of input.items) {
    if (!isLive(item) || item.start_local === null || item.start_tz === null) continue;
    const start = instantOf(item.start_local, item.start_tz);
    const startMs = Date.parse(start);

    if (item.kind === 'transport' && item.end_local !== null && item.end_tz !== null) {
      const arrival = instantOf(item.end_local, item.end_tz);
      const arrivalMs = Date.parse(arrival);
      if (startMs <= nowMs && nowMs < arrivalMs) {
        inProgress.push({
          itemId: item.id,
          title: item.title,
          departure: start,
          arrival,
          arrivalLocal: item.end_local as LocalDateTime,
          arrivalTz: item.end_tz as IanaZone,
          minutesRemaining: Math.ceil((arrivalMs - nowMs) / MS_PER_MINUTE),
        });
        continue;
      }
    }
    if (startMs > nowMs) {
      candidates.push(
        eventFor(
          {
            source: 'item',
            id: item.id,
            key: `item:${item.id}`,
            title: item.title,
            itemKind: item.kind,
          },
          start,
          item.start_tz,
          nowMs,
        ),
      );
    }
  }

  for (const stay of input.stays) {
    if (!isLive(stay)) continue;
    const events: Array<[UpcomingSource, string, string | null]> = [
      ['stay_check_in', stay.check_in_date, stay.check_in_time],
      ['stay_check_out', stay.check_out_date, stay.check_out_time],
    ];
    for (const [source, date, time] of events) {
      if (time === null) continue; // untimed stay events are not candidates
      const instant = instantOf(`${date}T${time}`, stay.timezone);
      if (Date.parse(instant) <= nowMs) continue;
      candidates.push(
        eventFor(
          { source, id: stay.id, key: `${source}:${stay.id}`, title: stay.name, itemKind: null },
          instant,
          stay.timezone,
          nowMs,
        ),
      );
    }
  }

  inProgress.sort(
    (a, b) => Date.parse(a.arrival) - Date.parse(b.arrival) || a.itemId.localeCompare(b.itemId),
  );
  candidates.sort(
    (a, b) => Date.parse(a.instant) - Date.parse(b.instant) || a.key.localeCompare(b.key),
  );
  return { inProgress, upcoming: candidates.slice(0, Math.max(0, limit)) };
}

export type RelativeDay =
  { kind: 'today' } | { kind: 'tomorrow' } | { kind: 'other'; daysFromToday: number };

/**
 * Today / tomorrow / other for an event, judged on the calendar of the EVENT's zone (a 00:30
 * event in Tokyo is "tomorrow" there even if it is still the same evening for the device).
 */
export function relativeDay(eventDate: IsoDate, eventTz: IanaZone, now: Date): RelativeDay {
  const daysFromToday = dayDelta(todayIn(eventTz, now), eventDate);
  if (daysFromToday === 0) return { kind: 'today' };
  if (daysFromToday === 1) return { kind: 'tomorrow' };
  return { kind: 'other', daysFromToday };
}
