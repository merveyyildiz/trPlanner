import type { TripStatus } from '@trplanner/shared';

// Calendar dates are formatted from their YYYY-MM-DD parts, never through Date + the device
// timezone, so a trip day reads the same wherever the phone happens to be. Month and weekday
// names are fixed tables because Hermes' Intl locale data differs between platforms.

const MONTHS = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
const WEEKDAYS = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];

interface DateParts {
  year: number;
  month: number;
  day: number;
}

function parts(isoDate: string): DateParts | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (match === null) {
    return null;
  }
  const [, year, month, day] = match;
  const parsed = { year: Number(year), month: Number(month), day: Number(day) };
  return parsed.month >= 1 && parsed.month <= 12 ? parsed : null;
}

export function formatDate(isoDate: string, withYear = true): string {
  const p = parts(isoDate);
  if (p === null) {
    return isoDate;
  }
  const label = `${p.day} ${MONTHS[p.month - 1]}`;
  return withYear ? `${label} ${p.year}` : label;
}

export function formatWeekday(isoDate: string): string {
  const p = parts(isoDate);
  if (p === null) {
    return '';
  }
  // UTC arithmetic on a calendar date: no local-zone offset can shift the weekday.
  return WEEKDAYS[new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay()] ?? '';
}

export function formatDateRange(start: string | null, end: string | null): string {
  if (start === null && end === null) {
    return 'Tarih belirlenmedi';
  }
  if (start !== null && end !== null) {
    const a = parts(start);
    const b = parts(end);
    if (a !== null && b !== null && a.year === b.year) {
      return `${formatDate(start, false)} – ${formatDate(end)}`;
    }
    return `${formatDate(start)} – ${formatDate(end)}`;
  }
  if (start !== null) {
    return `${formatDate(start)} tarihinden itibaren`;
  }
  return `${formatDate(end ?? '')} tarihine kadar`;
}

export function statusLabel(status: TripStatus): string {
  switch (status) {
    case 'upcoming':
      return 'Yaklaşan';
    case 'ongoing':
      return 'Devam ediyor';
    case 'past':
      return 'Geçmiş';
    case 'undated':
      return 'Tarihsiz';
    default: {
      const unreachable: never = status;
      return unreachable;
    }
  }
}

export function dayCountLabel(count: number): string {
  return `${count} gün`;
}

export function destinationCountLabel(count: number): string {
  return `${count} destinasyon`;
}
