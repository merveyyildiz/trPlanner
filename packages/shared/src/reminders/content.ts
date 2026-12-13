import type { IsoDate, IsoInstant } from '../branded-types.js';
import { addDays, fromInstant } from '../time/conversions.js';
import type { ReminderEvent } from './fire-time.js';
import type { ReminderContent, ReminderSource, ReminderTransportLike } from './types.js';

// ADR 0022 Part 2, option B: what / when / where. The inputs (types.ts) carry no booking ref,
// booking URL, seat, coach, cost or note text, so they cannot end up on a lock screen. Times are the
// EVENT's wall-clock time with its city, never converted to the device zone: the text stays right
// after the traveller's phone changes zone and the deterministic key does not depend on the device.

const MONTHS_TR = [
  'Oca',
  'Şub',
  'Mar',
  'Nis',
  'May',
  'Haz',
  'Tem',
  'Ağu',
  'Eyl',
  'Eki',
  'Kas',
  'Ara',
];
const WEEKDAYS_TR = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];

// Turkish names for the cities travellers most often name; any other zone falls back to its own
// city segment ("America/New_York" -> "New York").
const ZONE_CITY_TR: Readonly<Record<string, string>> = {
  'Europe/Istanbul': 'İstanbul',
  'Europe/Budapest': 'Budapeşte',
  'Europe/Rome': 'Roma',
  'Europe/Vienna': 'Viyana',
  'Europe/London': 'Londra',
  'Europe/Athens': 'Atina',
  'Europe/Prague': 'Prag',
  'Europe/Lisbon': 'Lizbon',
  'Europe/Moscow': 'Moskova',
  'Europe/Brussels': 'Brüksel',
  'Europe/Copenhagen': 'Kopenhag',
  'Europe/Warsaw': 'Varşova',
  'Europe/Zurich': 'Zürih',
  'Europe/Munich': 'Münih',
  'Asia/Tokyo': 'Tokyo',
  'Asia/Kathmandu': 'Katmandu',
  'Asia/Kolkata': 'Kalküta',
  'Asia/Dubai': 'Dubai',
  'Pacific/Auckland': 'Auckland',
};

/** City label of an IANA zone for notification text, e.g. "Europe/Budapest" -> "Budapeşte". */
export function zoneCityLabel(tz: string): string {
  const known = ZONE_CITY_TR[tz];
  if (known !== undefined) return known;
  const last = tz.split('/').pop() ?? tz;
  return last.replace(/_/g, ' ');
}

function dateLabel(date: IsoDate): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const weekday = WEEKDAYS_TR[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] ?? '';
  return `${d} ${MONTHS_TR[m - 1] ?? ''} ${weekday}`;
}

/** "10:15", "yarın 10:15" or "14 May Per 10:15", relative to the fire date in the event's zone. */
function whenLabel(event: ReminderEvent, fireAt: IsoInstant): string {
  const eventDate = event.local.slice(0, 10) as IsoDate;
  const clock = event.local.slice(11, 16);
  const fireDate = fromInstant(fireAt, event.tz).slice(0, 10) as IsoDate;
  if (fireDate === eventDate) return clock;
  if (addDays(fireDate, 1) === eventDate) return `yarın ${clock}`;
  return `${dateLabel(eventDate)} ${clock}`;
}

const MODE_LABEL_TR: Readonly<Record<string, string>> = {
  flight: 'Uçuş',
  train: 'Tren',
  bus: 'Otobüs',
  ferry: 'Vapur',
  car: 'Araç',
  other: 'Ulaşım',
};

function clean(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function transportBody(t: ReminderTransportLike): string[] {
  const fromPlace = clean(t.from_name) ?? clean(t.from_code);
  const to = clean(t.to_name) ?? clean(t.to_code);
  const terminal = clean(t.terminal);
  const gate = clean(t.gate);
  const platform = clean(t.platform);
  // Spec S4: the platform belongs to the departure point ("Roma Termini, Peron 12 – Firenze").
  // Without a departure point it has nothing to attach to and goes to the "where" part.
  const from = fromPlace && platform ? `${fromPlace}, Peron ${platform}` : fromPlace;
  const route = from && to ? `${from} – ${to}` : (from ?? to);
  const where = [
    terminal ? `Terminal ${terminal}` : null,
    gate ? `Kapı ${gate}` : null,
    platform && !fromPlace ? `Peron ${platform}` : null,
  ].filter((part): part is string => part !== null);
  return [route, where.length > 0 ? where.join(', ') : null].filter(
    (part): part is string => part !== null,
  );
}

/**
 * Title and body of the notification for one reminder (Turkish, ADR 0022 option B). The body only
 * uses fields the user filled, skips empty ones and falls back to the event's date.
 */
export function buildReminderContent(
  source: ReminderSource,
  event: ReminderEvent,
  fireAt: IsoInstant,
): ReminderContent {
  const when = whenLabel(event, fireAt);
  const zone = `(${zoneCityLabel(event.tz)} saati)`;
  const fallbackBody = dateLabel(event.local.slice(0, 10) as IsoDate);

  if ('stay' in source) {
    const { stay, reminder } = source;
    const verb = reminder.anchor === 'check_in' ? 'giriş' : 'çıkış';
    const body = clean(stay.address);
    return { title: `${stay.name} · ${verb} ${when} ${zone}`, body: body ?? fallbackBody };
  }

  const { item, transport } = source;
  if (item.kind === 'transport') {
    const label = MODE_LABEL_TR[transport?.mode ?? 'other'] ?? 'Ulaşım';
    const code = clean(transport?.number) ?? clean(item.title);
    const head = code ? `${label} ${code}` : label;
    const parts = transport ? transportBody(transport) : [];
    const location = clean(item.location_text);
    if (parts.length === 0 && location) parts.push(location);
    return {
      title: `${head} · ${when} kalkış ${zone}`,
      body: parts.length > 0 ? parts.join(' · ') : fallbackBody,
    };
  }

  return {
    title: `${item.title} · ${when} ${zone}`,
    body: clean(item.location_text) ?? fallbackBody,
  };
}
