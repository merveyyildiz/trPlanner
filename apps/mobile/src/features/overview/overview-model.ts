import {
  nextUpcoming,
  nightsWithoutStay,
  relativeDay,
  todayIn,
  tripStatus,
  type IanaZone,
  type IsoDate,
  type TransportMode,
  type TripStatus,
  type UpcomingEvent,
} from '@trplanner/shared';
import { addDays, toInstant } from '@trplanner/shared/time';
import type { LocalDateTime } from '@trplanner/shared';

import { formatDuration, speakDuration } from '@/features/itinerary/item-format';
import type { ItineraryItem } from '@/features/itinerary/types';
import { nightsLabel } from '@/features/stays/stay-form';
import type { Stay } from '@/features/stays/types';
import {
  buildTransportRowModel,
  dateWithWeekday,
  deviceTimeNote,
  zoneCityName,
} from '@/features/transport/transport-model';
import type { TransportDetail } from '@/features/transport/types';
import { formatDate, formatDateRange, formatWeekday } from '@/features/trips/format';
import type { Destination, Trip, TripDay } from '@/features/trips/trip-types';

// Pure view-model for the trip overview (UX spec S10). Everything is derived from stored records
// and an injected `now`; nothing is written and nothing depends on the device zone except the
// optional "same clock" check, which takes the device offset as a parameter.

const MINUTES_PER_DAY = 24 * 60;

/** Whole calendar days from `from` to `to` (both YYYY-MM-DD). */
function daysBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number) as [number, number, number];
  const [ty, tm, td] = to.split('-').map(Number) as [number, number, number];
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000);
}

// ---- 1. header --------------------------------------------------------------------------

export interface HeaderModel {
  dateRange: string;
  dayCount: number;
  dayCountLabel: string;
  status: TripStatus;
  /** `İstanbul → Budapeşte → Viyana` in trip order; null without destinations. */
  destinationLine: string | null;
}

export function headerModel(
  trip: Pick<Trip, 'start_date' | 'end_date' | 'primary_timezone'>,
  days: readonly TripDay[],
  destinations: readonly Destination[],
  now: Date,
): HeaderModel {
  const names = destinations.map((destination) => destination.name);
  return {
    dateRange: formatDateRange(trip.start_date, trip.end_date),
    dayCount: days.length,
    dayCountLabel: `${days.length} gün`,
    status: tripStatus(
      trip.start_date as IsoDate | null,
      trip.end_date as IsoDate | null,
      trip.primary_timezone as IanaZone,
      now,
    ),
    destinationLine: names.length === 0 ? null : names.join(' → '),
  };
}

// ---- 2. today shortcut ------------------------------------------------------------------

export interface TodayShortcut {
  dayId: string;
  dayNumber: number;
  label: string;
}

/** Only while the trip is ongoing and today (in the trip's zone) is one of its days. */
export function todayShortcut(
  trip: Pick<Trip, 'start_date' | 'end_date' | 'primary_timezone'>,
  days: readonly TripDay[],
  now: Date,
): TodayShortcut | null {
  const status = tripStatus(
    trip.start_date as IsoDate | null,
    trip.end_date as IsoDate | null,
    trip.primary_timezone as IanaZone,
    now,
  );
  if (status !== 'ongoing') return null;
  // Same rule as dayRows.isToday: each day is judged in its own zone.
  const index = days.findIndex(
    (candidate) => todayIn(candidate.timezone as IanaZone, now) === candidate.date,
  );
  const day = days[index];
  if (day === undefined) return null;
  return { dayId: day.id, dayNumber: index + 1, label: `Bugün · Gün ${index + 1}` };
}

// ---- 3. next ----------------------------------------------------------------------------

export interface NextRow {
  key: string;
  title: string;
  /** Item kind (`meal`, `transport`, ...) or `stay_event` for check-in / check-out. */
  kind: string;
  /** `Bugün` / `Yarın` / `16 May Cmt`, judged in the event's own zone. */
  dayLabel: string;
  time: string;
  /** City label when the event's clock differs from the device's at that moment. */
  zoneLabel: string | null;
  /** `2 sa 15 dk sonra` for events less than 24 h away. */
  untilLabel: string | null;
  bookingRef: string | null;
  /** The day to open (null when the event's date is not a trip day). */
  dayId: string | null;
  open: { kind: 'item'; id: string } | { kind: 'stay'; id: string };
  accessibilityLabel: string;
}

export interface InProgressRow {
  key: string;
  title: string;
  /** `Yoldasın · TK1035 · varış 07:05 Budapeşte saati`. */
  label: string;
  dayId: string | null;
  itemId: string;
}

export type NextSectionModel =
  | { kind: 'finished'; label: string }
  | {
      kind: 'list';
      /** `12 gün sonra başlıyor` before the trip, else null. */
      startsIn: string | null;
      inProgress: InProgressRow[];
      rows: NextRow[];
      /** Nothing timed is left (and nothing is in progress). */
      empty: boolean;
    };

function untilLabel(minutes: number): string | null {
  if (minutes >= MINUTES_PER_DAY) return null;
  return minutes < 1 ? 'birazdan' : `${formatDuration(minutes)} sonra`;
}

function relativeLabel(event: UpcomingEvent, now: Date): string {
  const rel = relativeDay(event.date, event.tz, now);
  if (rel.kind === 'today') return 'Bugün';
  if (rel.kind === 'tomorrow') return 'Yarın';
  return `${formatDate(event.date, false)} ${formatWeekday(event.date)}`;
}

export function nextSection(args: {
  trip: Pick<Trip, 'start_date' | 'end_date' | 'primary_timezone'>;
  days: readonly TripDay[];
  items: readonly ItineraryItem[];
  stays: readonly Stay[];
  now: Date;
  /** Device UTC offset in minutes at an instant (ms); injectable for tests. */
  deviceOffsetAt?: (ms: number) => number;
}): NextSectionModel {
  const { trip, days, items, stays, now } = args;
  const status = tripStatus(
    trip.start_date as IsoDate | null,
    trip.end_date as IsoDate | null,
    trip.primary_timezone as IanaZone,
    now,
  );
  // Stay check-in/out items are generated rows of the stay; the stay itself supplies the event.
  const plan = items.filter((item) => item.day_id !== null && item.kind !== 'stay_event');
  const result = nextUpcoming({ items: plan, stays, now }, 3);
  const itemsById = new Map(items.map((item) => [item.id, item]));
  const staysById = new Map(stays.map((stay) => [stay.id, stay]));
  const dayIdByDate = new Map(days.map((day) => [day.date, day.id]));

  const inProgress: InProgressRow[] = result.inProgress.map((transport) => {
    const item = itemsById.get(transport.itemId);
    const arrive = transport.arrivalLocal.slice(11, 16);
    return {
      key: `progress:${transport.itemId}`,
      title: transport.title,
      label: `Yoldasın · ${transport.title} · varış ${arrive} ${zoneCityName(transport.arrivalTz)} saati`,
      dayId: item?.day_id ?? null,
      itemId: transport.itemId,
    };
  });

  // A finished trip can still have a leg in the air (an overnight return flight on the last day).
  if (status === 'past' && result.inProgress.length === 0 && result.upcoming.length === 0) {
    return { kind: 'finished', label: 'Seyahat tamamlandı.' };
  }

  const rows: NextRow[] = result.upcoming.map((event) => {
    const isStay = event.source !== 'item';
    const item = isStay ? undefined : itemsById.get(event.id);
    const stay = isStay ? staysById.get(event.id) : undefined;
    const time = event.local.slice(11, 16);
    const day = relativeLabel(event, now);
    const clockDiffers = deviceTimeNote(event.local, event.tz, args.deviceOffsetAt) !== null;
    const zoneLabel = clockDiffers ? zoneCityName(event.tz) : null;
    const until = untilLabel(event.minutesUntil);
    const bookingRef = (isStay ? stay?.booking_ref : item?.booking_ref) ?? null;
    const kind = isStay ? 'stay_event' : (event.itemKind ?? 'activity');
    const prefix =
      event.source === 'stay_check_in'
        ? 'Giriş: '
        : event.source === 'stay_check_out'
          ? 'Çıkış: '
          : '';
    const title = `${prefix}${event.title}`;
    const spoken = [
      `${day} ${time}${zoneLabel === null ? '' : ` ${zoneLabel} saati`}`,
      until === null ? null : speakUntil(event.minutesUntil),
      title,
    ]
      .filter((part): part is string => part !== null)
      .join(', ');
    return {
      key: event.key,
      title,
      kind,
      dayLabel: day,
      time,
      zoneLabel,
      untilLabel: until,
      bookingRef: bookingRef !== null && bookingRef !== '' ? bookingRef : null,
      dayId: isStay ? (dayIdByDate.get(event.date) ?? null) : (item?.day_id ?? null),
      open: isStay ? { kind: 'stay', id: event.id } : { kind: 'item', id: event.id },
      accessibilityLabel: spoken,
    };
  });

  const startsIn =
    status === 'upcoming' && trip.start_date !== null
      ? `${daysBetween(todayIn(trip.primary_timezone as IanaZone, now), trip.start_date)} gün sonra başlıyor`
      : null;

  return {
    kind: 'list',
    startsIn,
    inProgress,
    rows,
    empty: rows.length === 0 && inProgress.length === 0,
  };
}

/** Spoken form of `2 sa 15 dk` for the screen reader (kept next to the model that builds it). */
export function speakUntil(minutes: number): string {
  return `${speakDuration(minutes)} sonra`;
}

// ---- 4. stays ---------------------------------------------------------------------------

export interface StayRowModel {
  id: string;
  name: string;
  /** `12–16 May · 4 gece`. */
  dates: string;
  bookingRef: string | null;
  checkInDayId: string | null;
}

/** `12–16 May` within a month, `30 Nis – 2 May` across months. */
export function shortRange(from: string, to: string): string {
  const [, fromMonth] = from.split('-');
  const [, toMonth] = to.split('-');
  if (fromMonth === toMonth) {
    return `${Number(from.slice(8, 10))}–${formatDate(to, false)}`;
  }
  return `${formatDate(from, false)} – ${formatDate(to, false)}`;
}

export function stayRows(stays: readonly Stay[], days: readonly TripDay[]): StayRowModel[] {
  const dayIdByDate = new Map(days.map((day) => [day.date, day.id]));
  return [...stays]
    .sort((a, b) => a.check_in_date.localeCompare(b.check_in_date) || a.id.localeCompare(b.id))
    .map((stay) => {
      const nights = nightsLabel(stay.check_in_date, stay.check_out_date);
      return {
        id: stay.id,
        name: stay.name,
        dates: `${shortRange(stay.check_in_date, stay.check_out_date)}${nights === null ? '' : ` · ${nights}`}`,
        bookingRef: stay.booking_ref !== null && stay.booking_ref !== '' ? stay.booking_ref : null,
        checkInDayId: dayIdByDate.get(stay.check_in_date) ?? null,
      };
    });
}

export interface NightGapModel {
  /** First uncovered night's date (the check-in date `Konaklama ekle` should start from). */
  from: string;
  label: string;
}

/**
 * One line per run of nights with no stay. A single night reads `16–17 May gecesi için konaklama
 * yok`; several read `16–19 May arası konaklama yok`. No suggestion is attached.
 */
export function nightGaps(
  stays: readonly Stay[],
  startDate: string | null,
  endDate: string | null,
): NightGapModel[] {
  if (startDate === null || endDate === null) return [];
  return nightsWithoutStay(stays, startDate as IsoDate, endDate as IsoDate).map((run) => {
    const end = addDays(run.to, 1);
    const single = run.from === run.to;
    return {
      from: run.from,
      label: single
        ? `${shortRange(run.from, end)} gecesi için konaklama yok`
        : `${shortRange(run.from, end)} arası konaklama yok`,
    };
  });
}

// ---- 5. transport -----------------------------------------------------------------------

export interface TransportRowModel {
  itemId: string;
  mode: TransportMode;
  modeLabel: string;
  route: string;
  /** `14 May 22:30 → 07:05 +1`. */
  when: string;
  bookingRef: string | null;
  dayId: string | null;
  accessibilityLabel: string;
}

function departureMs(item: ItineraryItem): number {
  if (item.start_local === null || item.start_tz === null) return Number.POSITIVE_INFINITY;
  return Date.parse(
    toInstant(item.start_local as LocalDateTime, item.start_tz as IanaZone).instant,
  );
}

/** Legs ordered by departure instant (presentation only); legs without a time come last. */
export function transportRows(
  items: readonly ItineraryItem[],
  details: Readonly<Record<string, TransportDetail>>,
): TransportRowModel[] {
  return items
    .filter((item) => item.kind === 'transport')
    .map((item) => ({ item, at: departureMs(item) }))
    .sort((a, b) => (a.at === b.at ? a.item.sort_key.localeCompare(b.item.sort_key) : a.at - b.at))
    .map(({ item }) => {
      const model = buildTransportRowModel(item, details[item.id] ?? null, '');
      const date =
        item.start_local === null ? null : dateWithWeekday(item.start_local.slice(0, 10));
      const arrive =
        model.arriveTime === null
          ? null
          : `${model.arriveTime}${model.arriveBadge === null ? '' : ` ${model.arriveBadge}`}`;
      const depart = model.departTime;
      const times =
        depart === null ? 'Saat belli değil' : `${depart}${arrive === null ? '' : ` → ${arrive}`}`;
      const when = date === null ? times : `${date} ${times}`;
      return {
        itemId: item.id,
        mode: model.mode,
        modeLabel: model.modeLabel,
        route: model.route,
        when,
        bookingRef: model.bookingRef,
        dayId: item.day_id,
        accessibilityLabel: `${model.accessibilityLabel}`,
      };
    });
}

// ---- 6. days ----------------------------------------------------------------------------

export interface DayRowModel {
  dayId: string;
  dayNumber: number;
  /** `Gün 3 · 14 May Per · Budapeşte`. */
  title: string;
  /** `5 öğe · 09:30'da başlıyor`, or `Henüz plan yok`. */
  summary: string;
  hasTransport: boolean;
  hasStayEvent: boolean;
  isToday: boolean;
}

/** `09:30` of the earliest timed item of a day, compared as instants (items may differ in zone). */
function firstTime(items: readonly ItineraryItem[]): string | null {
  let best: { ms: number; time: string } | null = null;
  for (const item of items) {
    if (item.start_local === null || item.start_tz === null) continue;
    const ms = departureMs(item);
    if (best === null || ms < best.ms) {
      best = { ms, time: item.start_local.slice(11, 16) };
    }
  }
  return best === null ? null : best.time;
}

export function dayRows(
  days: readonly TripDay[],
  destinations: readonly Destination[],
  items: readonly ItineraryItem[],
  now: Date,
): DayRowModel[] {
  const cityById = new Map(destinations.map((destination) => [destination.id, destination.name]));
  const byDay = new Map<string, ItineraryItem[]>();
  for (const item of items) {
    if (item.day_id === null) continue;
    const list = byDay.get(item.day_id) ?? [];
    list.push(item);
    byDay.set(item.day_id, list);
  }
  return days.map((day, index) => {
    const dayItems = byDay.get(day.id) ?? [];
    const city = day.destination_id === null ? null : (cityById.get(day.destination_id) ?? null);
    const start = firstTime(dayItems);
    const title = [
      `Gün ${index + 1}`,
      `${formatDate(day.date, false)} ${formatWeekday(day.date)}`,
      ...(city === null ? [] : [city]),
    ].join(' · ');
    const summary =
      dayItems.length === 0
        ? 'Henüz plan yok'
        : `${dayItems.length} öğe${start === null ? '' : ` · ${start}'da başlıyor`}`;
    return {
      dayId: day.id,
      dayNumber: index + 1,
      title,
      summary,
      hasTransport: dayItems.some((item) => item.kind === 'transport'),
      hasStayEvent: dayItems.some((item) => item.kind === 'stay_event'),
      isToday: todayIn(day.timezone as IanaZone, now) === day.date,
    };
  });
}

/** Trips longer than this collapse to the first `COLLAPSED_DAYS` days. */
export const COLLAPSE_AFTER_DAYS = 14;
export const COLLAPSED_DAYS = 7;

export function visibleDayRows<T>(rows: readonly T[], expanded: boolean): T[] {
  if (expanded || rows.length <= COLLAPSE_AFTER_DAYS) return [...rows];
  return rows.slice(0, COLLAPSED_DAYS);
}
