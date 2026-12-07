import {
  CITIES,
  type ArrivalRow,
  type IanaZone,
  type IsoInstant,
  type LocalDateTime,
  type TransportMode,
} from '@trplanner/shared';
import { fromInstant, toInstant } from '@trplanner/shared/time';

import { cityOf, formatDuration, speakDuration, timeOf } from '@/features/itinerary/item-format';
import type { ItineraryItem } from '@/features/itinerary/types';
import { formatDate, formatWeekday } from '@/features/trips/format';

import { dayOffsetBetween, elapsedMinutes } from './arrival';
import type { TransportDetail } from './types';

// Pure presentation helpers for transport: labels, the row/sheet view model and the spoken forms.
// Times are always shown in their own zone (datetime-timezones rule 5).

export const TRANSPORT_MODE_ORDER: readonly TransportMode[] = [
  'flight',
  'train',
  'bus',
  'ferry',
  'car',
  'other',
];

export const MODE_LABEL: Record<TransportMode, string> = {
  flight: 'Uçak',
  train: 'Tren',
  bus: 'Otobüs',
  ferry: 'Feribot',
  car: 'Araç',
  other: 'Diğer',
};

/** Screen-reader noun for the mode ("Uçuş, ..."). */
const MODE_NOUN: Record<TransportMode, string> = {
  flight: 'Uçuş',
  train: 'Tren yolculuğu',
  bus: 'Otobüs yolculuğu',
  ferry: 'Feribot yolculuğu',
  car: 'Araç yolculuğu',
  other: 'Ulaşım',
};

const BY_ZONE = new Map<string, string>();
for (const city of CITIES) {
  if (!BY_ZONE.has(city.timezone)) BY_ZONE.set(city.timezone, city.name);
}

/**
 * A city name for a zone: the first listed city in it (popular first), else the zone's own place
 * name. The transport rows store zones, not the picked city (ADR 0016), so this is the best label.
 */
export function zoneCityName(zone: string): string {
  return BY_ZONE.get(zone) ?? cityOf(zone);
}

/** `+1`, `−1` (typographic minus), or null for the same day. */
export function offsetBadge(offset: number): string | null {
  if (offset === 0) return null;
  return offset > 0 ? `+${offset}` : `−${Math.abs(offset)}`;
}

/** Day offset in words for the screen reader. */
export function offsetSpoken(offset: number): string | null {
  if (offset === 0) return null;
  if (offset === 1) return 'ertesi gün';
  if (offset === -1) return 'bir önceki gün';
  return offset > 0 ? `${offset} gün sonra` : `${Math.abs(offset)} gün önce`;
}

/** `A B C 1 2 3`: a booking code spelled out, so it is not read as a word. */
export function spellOut(code: string): string {
  return code.trim().split('').join(' ');
}

export interface TransportRowModel {
  mode: TransportMode;
  modeLabel: string;
  /** `IST → BUD`, else endpoint names, else cities, else the item title. */
  route: string;
  /** `İstanbul Havalimanı → Budapeşte Ferenc Liszt`, only when it adds to the route line. */
  secondary: string | null;
  departTime: string | null;
  arriveTime: string | null;
  /** `+1` / `−1`, or null. */
  arriveBadge: string | null;
  /** Offset in whole days (arrival date minus departure date), 0 when unknown. */
  dayOffset: number;
  /** City label under a time, only when its zone differs from the day's zone. */
  departZone: string | null;
  arriveZone: string | null;
  durationMinutes: number | null;
  durationLabel: string | null;
  /** Arrival wall clock reads earlier than departure on the same date (westbound); valid. */
  westbound: boolean;
  westboundNote: string | null;
  carrierLine: string | null;
  seat: string | null;
  bookingRef: string | null;
  accessibilityLabel: string;
}

function routeParts(
  item: ItineraryItem,
  detail: TransportDetail | null,
): { route: string; secondary: string | null } {
  const fromCity = item.start_tz === null ? null : zoneCityName(item.start_tz);
  const toCity = item.end_tz === null ? null : zoneCityName(item.end_tz);
  const codes =
    detail?.from_code && detail.to_code ? `${detail.from_code} → ${detail.to_code}` : null;
  const names =
    detail?.from_name && detail.to_name ? `${detail.from_name} → ${detail.to_name}` : null;
  const cities = fromCity !== null && toCity !== null ? `${fromCity} → ${toCity}` : null;
  const route = codes ?? names ?? cities ?? item.title;
  const secondary = codes !== null ? names : null;
  return { route, secondary };
}

export function buildTransportRowModel(
  item: ItineraryItem,
  detail: TransportDetail | null,
  dayTz: string,
): TransportRowModel {
  const mode: TransportMode = detail?.mode ?? 'other';
  const { route, secondary } = routeParts(item, detail);
  const departTime = timeOf(item.start_local);
  const arriveTime = timeOf(item.end_local);

  const hasBoth =
    item.start_local !== null &&
    item.start_tz !== null &&
    item.end_local !== null &&
    item.end_tz !== null;
  const dayOffset = hasBoth
    ? dayOffsetBetween(item.start_local?.slice(0, 10) ?? '', item.end_local?.slice(0, 10) ?? '')
    : 0;
  const durationMinutes = hasBoth
    ? elapsedMinutes(
        item.start_local ?? '',
        item.start_tz ?? '',
        item.end_local ?? '',
        item.end_tz ?? '',
      )
    : null;
  const westbound =
    hasBoth &&
    dayOffset === 0 &&
    (arriveTime ?? '') < (departTime ?? '') &&
    (durationMinutes ?? 0) >= 0;
  const durationLabel = durationMinutes === null ? null : formatDuration(durationMinutes);

  const departZone =
    item.start_tz !== null && item.start_tz !== dayTz ? zoneCityName(item.start_tz) : null;
  const arriveZone =
    item.end_tz !== null && item.end_tz !== dayTz ? zoneCityName(item.end_tz) : null;

  const carrierLine =
    [detail?.carrier, detail?.number].filter((part): part is string => !!part).join(' ') || null;
  const seat = detail?.seat ? detail.seat : null;

  const sentences: string[] = [];
  const head = [
    MODE_NOUN[mode],
    detail?.carrier && detail.number ? `${detail.carrier} ${detail.number}` : (carrierLine ?? ''),
    item.start_tz !== null && item.end_tz !== null
      ? `${zoneCityName(item.start_tz)} ile ${zoneCityName(item.end_tz)} arası`
      : item.title,
  ].filter((part) => part !== '');
  sentences.push(head.join(', '));
  if (departTime !== null && item.start_tz !== null) {
    sentences.push(`Kalkış ${departTime} ${zoneCityName(item.start_tz)} saati`);
  } else {
    sentences.push('Kalkış saati belli değil');
  }
  if (arriveTime !== null && item.end_tz !== null) {
    const day = offsetSpoken(dayOffset);
    sentences.push(
      `Varış ${day === null ? '' : `${day} `}${arriveTime} ${zoneCityName(item.end_tz)} saati`,
    );
  }
  if (durationMinutes !== null) sentences.push(`Süre ${speakDuration(durationMinutes)}`);
  if (seat !== null) sentences.push(`Koltuk ${seat}`);
  if (westbound) sentences.push('Yerel saatle kalkıştan önce varıyor');

  return {
    mode,
    modeLabel: MODE_LABEL[mode],
    route,
    secondary,
    departTime,
    arriveTime,
    arriveBadge: offsetBadge(dayOffset),
    dayOffset,
    departZone,
    arriveZone,
    durationMinutes,
    durationLabel,
    westbound,
    westboundNote:
      westbound && durationLabel !== null
        ? `Yerel saatle kalkıştan önce varıyor · süre ${durationLabel}`
        : null,
    carrierLine,
    seat,
    bookingRef: item.booking_ref !== null && item.booking_ref !== '' ? item.booking_ref : null,
    accessibilityLabel: sentences.join('. '),
  };
}

/** Route line of a derived arrival row: codes, else names, else the two cities. */
export function arrivalRouteTitle(row: ArrivalRow): string {
  const t = row.transport;
  if (t?.from_code && t.to_code) return `${t.from_code} → ${t.to_code}`;
  if (t?.from_name && t.to_name) return `${t.from_name} → ${t.to_name}`;
  return `${zoneCityName(row.departureTz)} → ${zoneCityName(row.arrivalTz)}`;
}

/** `TK 1035` style line of the carrier and number, or null. */
export function arrivalCarrierLine(row: ArrivalRow): string | null {
  const t = row.transport;
  return [t?.carrier, t?.number].filter((part): part is string => !!part).join(' ') || null;
}

/** Spoken label of a derived arrival row ("Varış, önceki günden: ..."). */
export function arrivalAccessibilityLabel(row: ArrivalRow): string {
  const departed = row.dayOffset > 0 ? 'kalktı' : 'kalkacak';
  const lead = row.dayOffset > 0 ? 'Varış, önceki günden' : 'Varış, sonraki günkü kalkıştan';
  const cities = `${zoneCityName(row.departureTz)} ile ${zoneCityName(row.arrivalTz)} arası`;
  const day = offsetSpoken(row.dayOffset);
  return [
    `${lead}: ${dateWithWeekday(row.departureDate)} ${departed}, ${cities}`,
    `Varış ${timeOf(row.arrivalLocal) ?? ''} ${zoneCityName(row.arrivalTz)} saati${day === null ? '' : `, ${day}`}`,
    `Süre ${speakDuration(row.durationMinutes)}`,
  ].join('. ');
}

/** `14 May Per`. */
export function dateWithWeekday(isoDate: string): string {
  return `${formatDate(isoDate, false)} ${formatWeekday(isoDate)}`;
}

/**
 * `Senin saatinle 20:30`, or null when the device's clock agrees with `tz` at that moment. The
 * device zone is only used here, for "what time is that for me" (datetime-timezones rule 1).
 */
export function deviceTimeNote(
  local: string,
  tz: string,
  deviceOffsetMinutesAt: (ms: number) => number = (ms) => -new Date(ms).getTimezoneOffset(),
): string | null {
  const ms = Date.parse(toInstant(local as LocalDateTime, tz as IanaZone).instant);
  const zoneOffset = Math.round((Date.parse(`${local}:00Z`) - ms) / 60_000);
  const deviceOffset = deviceOffsetMinutesAt(ms);
  if (zoneOffset === deviceOffset) return null;
  const device = new Date(ms + deviceOffset * 60_000).toISOString();
  const sameDay = device.slice(0, 10) === local.slice(0, 10);
  return `Senin saatinle ${device.slice(11, 16)}${sameDay ? '' : ` (${formatDate(device.slice(0, 10), false)})`}`;
}

/** `UTC+3 · şu an 14:05` for the city search rows: confirms the zone at a glance. */
export function cityClockLabel(zone: string, nowMs: number): string {
  // `local` has minute precision, so compare it with a minute-aligned instant or seconds skew the offset.
  const minuteMs = Math.floor(nowMs / 60_000) * 60_000;
  const local = fromInstant(new Date(minuteMs).toISOString() as IsoInstant, zone as IanaZone);
  const offset = Math.round((Date.parse(`${local}:00Z`) - minuteMs) / 60_000);
  const sign = offset < 0 ? '−' : '+';
  const abs = Math.abs(offset);
  const hours = Math.floor(abs / 60);
  const minutes = abs % 60;
  const utc = `UTC${sign}${hours}${minutes === 0 ? '' : `:${String(minutes).padStart(2, '0')}`}`;
  return `${utc} · şu an ${local.slice(11, 16)}`;
}
