import {
  fromInstant,
  reminderFireAt,
  type IanaZone,
  type IsoInstant,
  type ReminderAnchor,
  type ReminderEvent,
  type ResolvedReminderEvent,
} from '@trplanner/shared';

import { zoneCityName } from '@/features/transport/transport-model';
import { formatDate, formatWeekday } from '@/features/trips/format';

import { formatOffsetAmount, formatReminderOffset } from './offset-format';
import type { Reminder } from './types';

// Pure presentation of a reminder row (spec S2). Fire times are shown in the event's own zone; the
// device zone only produces the optional "Senin saatinle" line (datetime-timezones rule 1).

const MONTHS_LONG = [
  'Ocak',
  'Şubat',
  'Mart',
  'Nisan',
  'Mayıs',
  'Haziran',
  'Temmuz',
  'Ağustos',
  'Eylül',
  'Ekim',
  'Kasım',
  'Aralık',
];
const WEEKDAYS_LONG = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];

/** `14 May Per 07:15` from a local `YYYY-MM-DDTHH:mm`. */
export function dateTimeLabel(local: string): string {
  const date = local.slice(0, 10);
  return `${formatDate(date, false)} ${formatWeekday(date)} ${local.slice(11, 16)}`;
}

/** `14 Mayıs Perşembe 07:15`: the spoken form (abbreviations are read letter by letter). */
export function spokenDateTime(local: string): string {
  const date = local.slice(0, 10);
  const [year, month, day] = date.split('-').map(Number);
  if (year === undefined || month === undefined || day === undefined) return local;
  const weekday = WEEKDAYS_LONG[new Date(Date.UTC(year, month - 1, day)).getUTCDay()] ?? '';
  return `${day} ${MONTHS_LONG[month - 1] ?? ''} ${weekday} ${local.slice(11, 16)}`;
}

export type ReminderStatus = 'past' | 'no_time' | 'idea';

export const STATUS_LABEL: Record<ReminderStatus, string> = {
  past: 'Geçmiş, bildirim gönderilmeyecek',
  no_time: 'Saat yok, bildirim gönderilmeyecek',
  idea: 'Fikirlerde, bildirim gönderilmeyecek',
};

export interface FireTimeInfo {
  fireMs: number;
  /** Fire time in the event zone, local `YYYY-MM-DDTHH:mm`. */
  local: string;
  /** `14 May Per 07:15`, plus ` · İstanbul saati` when the device clock reads differently. */
  line: string;
  /** `Senin saatinle 06:15` / `Senin saatinle 13 May 23:30`, or null when the clocks agree. */
  deviceLine: string | null;
  spoken: string;
  /** The device clock reads differently from the event zone at this instant. */
  zoneDiffers: boolean;
}

/** The fire instant of an offset before an event, with its labels in the event zone. */
export function fireTimeInfo(
  event: ReminderEvent,
  offsetMinutes: number,
  deviceZone: string,
): FireTimeInfo {
  const fireAt: IsoInstant = reminderFireAt(event, offsetMinutes);
  const local = fromInstant(fireAt, event.tz);
  let deviceLocal: string | null = null;
  try {
    // An unknown device zone must not break the row: it only drops the optional extra line.
    deviceLocal = fromInstant(fireAt, deviceZone as IanaZone);
  } catch {
    deviceLocal = null;
  }
  const differs = deviceLocal !== null && deviceLocal !== local;
  const base = dateTimeLabel(local);
  const spokenBase = spokenDateTime(local);
  let deviceLine: string | null = null;
  if (differs && deviceLocal !== null) {
    deviceLine =
      deviceLocal.slice(0, 10) === local.slice(0, 10)
        ? `Senin saatinle ${deviceLocal.slice(11, 16)}`
        : `Senin saatinle ${formatDate(deviceLocal.slice(0, 10), false)} ${deviceLocal.slice(11, 16)}`;
  }
  const zone = `${zoneCityName(event.tz)} saati`;
  return {
    fireMs: Date.parse(fireAt),
    local,
    line: differs ? `${base} · ${zone}` : base,
    deviceLine,
    spoken: differs ? `${spokenBase}, ${zone}` : spokenBase,
    zoneDiffers: differs,
  };
}

/** `3 saat önce`, `Kalkıştan 3 saat önce`, `Giriş · 1 gün önce`, `Çıkış saatinde`. */
export function ruleLabel(
  anchor: ReminderAnchor,
  offsetMinutes: number,
  isTransport: boolean,
): string {
  if (anchor === 'start') {
    if (!isTransport) return formatReminderOffset(offsetMinutes);
    return offsetMinutes <= 0
      ? 'Kalkış saatinde'
      : `Kalkıştan ${formatOffsetAmount(offsetMinutes)} önce`;
  }
  const prefix = anchor === 'check_in' ? 'Giriş' : 'Çıkış';
  return offsetMinutes <= 0
    ? `${prefix} saatinde`
    : `${prefix} · ${formatReminderOffset(offsetMinutes)}`;
}

/** `2 sa 15 dk sonra` while the reminder is less than 24 hours away, else null. */
export function countdownLabel(fireMs: number, nowMs: number): string | null {
  const diff = fireMs - nowMs;
  if (diff <= 0 || diff > 24 * 3_600_000) return null;
  return `${formatOffsetAmount(Math.max(1, Math.floor(diff / 60_000)))} sonra`;
}

export interface ReminderRowModel {
  id: string;
  rule: string;
  /** Null when the event has no resolvable time. */
  fireLine: string | null;
  countdown: string | null;
  deviceLine: string | null;
  status: ReminderStatus | null;
  fireMs: number | null;
  /** `Hatırlatma, kalkıştan 3 saat önce. 14 Mayıs Perşembe 07:15, İstanbul saati. ...` */
  spoken: string;
}

export function buildReminderRow(args: {
  reminder: Reminder;
  resolved: ResolvedReminderEvent;
  isTransport: boolean;
  nowMs: number;
  deviceZone: string;
}): ReminderRowModel {
  const { reminder, resolved, isTransport, nowMs, deviceZone } = args;
  const rule = ruleLabel(reminder.anchor, reminder.offset_minutes, isTransport);
  const spokenRule = `Hatırlatma, ${rule.toLocaleLowerCase('tr')}.`;
  if (!resolved.ok) {
    const status: ReminderStatus = resolved.reason === 'idea' ? 'idea' : 'no_time';
    return {
      id: reminder.id,
      rule,
      fireLine: null,
      countdown: null,
      deviceLine: null,
      status,
      fireMs: null,
      spoken: `${spokenRule} ${STATUS_LABEL[status]}.`,
    };
  }
  const info = fireTimeInfo(resolved.event, reminder.offset_minutes, deviceZone);
  const past = info.fireMs <= nowMs;
  const status: ReminderStatus | null = past ? 'past' : null;
  const parts = [
    spokenRule,
    `${info.spoken}.`,
    info.deviceLine === null ? null : `${info.deviceLine}.`,
    status === null ? null : `${STATUS_LABEL[status]}.`,
  ].filter((part): part is string => part !== null);
  return {
    id: reminder.id,
    rule,
    fireLine: info.line,
    countdown: past ? null : countdownLabel(info.fireMs, nowMs),
    deviceLine: info.deviceLine,
    status,
    fireMs: info.fireMs,
    spoken: parts.join(' '),
  };
}

/** Upcoming by fire instant, then the ones that cannot ring, with the past last (presentation only). */
export function sortReminderRows(rows: readonly ReminderRowModel[]): ReminderRowModel[] {
  const group = (row: ReminderRowModel): number =>
    row.status === null ? 0 : row.status === 'past' ? 2 : 1;
  return [...rows].sort(
    (a, b) =>
      group(a) - group(b) ||
      (a.fireMs ?? Number.MAX_SAFE_INTEGER) - (b.fireMs ?? Number.MAX_SAFE_INTEGER) ||
      (a.id < b.id ? -1 : 1),
  );
}

/** `Uçuş TK1035 · kalkış 14 May Per 10:15 İstanbul saati`: the editor's context line. */
export function eventContextLine(
  label: string,
  anchor: ReminderAnchor,
  event: ReminderEvent,
  showZone: boolean,
  isTransport = false,
): string {
  const word =
    anchor === 'start'
      ? isTransport
        ? 'kalkış'
        : null
      : anchor === 'check_in'
        ? 'giriş'
        : 'çıkış';
  const when = dateTimeLabel(event.local);
  const zone = showZone ? ` ${zoneCityName(event.tz)} saati` : '';
  return `${label} · ${word === null ? when : `${word} ${when}`}${zone}`;
}
