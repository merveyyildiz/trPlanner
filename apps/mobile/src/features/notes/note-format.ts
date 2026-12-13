import { fromInstant } from '@trplanner/shared/time';
import type { IanaZone, IsoInstant } from '@trplanner/shared';

import { formatDate } from '@/features/trips/format';

import type { PinnedNote } from './types';

// Pure text helpers for notes. The edit time is an INSTANT, so it is shown in the device zone
// (datetime-timezones rule 1: the device zone is only for "what time is it for me").

/** Collapsed notes show this many lines before `Devamını göster`. */
export const NOTE_PREVIEW_LINES = 6;
/** Pinned previews on the overview. */
export const PINNED_PREVIEW_LINES = 4;
/** The counter appears once a note is this long. */
export const NOTE_COUNTER_FROM = 9000;

export function deviceZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** `Düzenlendi 14 May 09:12`. */
export function formatEdited(updatedAt: string, zone: string = deviceZone()): string {
  const local = fromInstant(updatedAt as IsoInstant, zone as IanaZone);
  return `Düzenlendi ${formatDate(local.slice(0, 10), false)} ${local.slice(11, 16)}`;
}

/**
 * Whether a collapsed note could be cut off. A character/line heuristic rather than a layout
 * measurement: it only decides if the `Devamını göster` toggle exists, and a note this short can
 * never need it.
 */
export function mayNeedExpand(body: string, lines = NOTE_PREVIEW_LINES): boolean {
  return body.split('\n').length > lines || body.length > lines * 45;
}

export function noteCounter(length: number, max: number): string | null {
  return length >= NOTE_COUNTER_FROM
    ? `${length.toLocaleString('tr-TR')} / ${max.toLocaleString('tr-TR')}`
    : null;
}

/** Source label on the overview: `Gün 3`, the item/stay title, or `Seyahat`. */
export function pinnedSourceLabel(
  pinned: PinnedNote,
  dayNumberByDate: ReadonlyMap<string, number>,
): string {
  switch (pinned.target.kind) {
    case 'trip':
      return 'Seyahat';
    case 'day': {
      const number = pinned.date === null ? undefined : dayNumberByDate.get(pinned.date);
      return number === undefined ? 'Gün' : `Gün ${number}`;
    }
    case 'item':
      return pinned.title ?? 'Öğe';
    case 'stay':
      return pinned.title ?? 'Konaklama';
    default: {
      const unreachable: never = pinned.target;
      return unreachable;
    }
  }
}

/** Context line above the editor for a day target: `Gün 3 · 14 May`. */
export function dayContextLabel(dayNumber: number, date: string): string {
  return `Gün ${dayNumber} · ${formatDate(date, false)}`;
}

/** Full spoken label of a note card: the whole body, never truncated, plus its state. */
export function noteAccessibilityLabel(body: string, pinned: boolean, pending: boolean): string {
  return [body, pinned ? 'Sabitlenmiş' : null, pending ? 'Henüz eşitlenmedi' : null]
    .filter((part): part is string => part !== null)
    .join('. ');
}
