import { fromMinorUnits } from '@trplanner/shared';

import type { ItemKind, ItineraryItem } from './types';

// All UI copy here is Turkish and 24-hour. Nothing in this file touches the device timezone.

export const KIND_LABEL: Record<ItemKind, string> = {
  place: 'Gezilecek yer',
  meal: 'Yeme & içme',
  activity: 'Aktivite',
  transport: 'Ulaşım',
  stay_event: 'Konaklama',
  note: 'Not',
};

/** Kinds the item form can create or switch between; transport and stays have their own forms. */
export const SELECTABLE_KINDS: readonly ItemKind[] = ['activity', 'meal', 'note'];

/** HH:mm of a wall-clock `YYYY-MM-DDTHH:mm`, which is already in the item's own zone. */
export function timeOf(local: string | null): string | null {
  return local === null ? null : local.slice(11, 16);
}

export function dateOf(local: string | null): string | null {
  return local === null ? null : local.slice(0, 10);
}

/** `45 dk`, `1 sa 30 dk`, `2 sa`. */
export function formatDuration(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (hours === 0) {
    return `${rest} dk`;
  }
  return rest === 0 ? `${hours} sa` : `${hours} sa ${rest} dk`;
}

/** Screen-reader form of a duration: `1 saat 30 dakika`. */
export function speakDuration(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  const parts: string[] = [];
  if (hours > 0) {
    parts.push(`${hours} saat`);
  }
  if (rest > 0 || hours === 0) {
    parts.push(`${rest} dakika`);
  }
  return parts.join(' ');
}

/** City part of an IANA id (`Europe/Rome` -> `Rome`). Never an abbreviation like CET. */
export function cityOf(zone: string): string {
  return (zone.split('/').at(-1) ?? zone).replace(/_/g, ' ');
}

const CURRENCY_SYMBOL: Record<string, string> = { TRY: '₺', EUR: '€', USD: '$', GBP: '£' };

/** `1.250,00 €`: Turkish grouping, symbol (or ISO code) after the amount. */
export function formatMoney(minor: number, currency: string): string {
  const plain = fromMinorUnits(minor, currency);
  const negative = plain.startsWith('-');
  const [whole = '0', fraction] = plain.replace('-', '').split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const amount = fraction === undefined ? grouped : `${grouped},${fraction}`;
  return `${negative ? '-' : ''}${amount} ${CURRENCY_SYMBOL[currency] ?? currency}`;
}

/** Totals per currency, never summed across currencies. Insertion order = first seen. */
export function costTotals(
  items: readonly Pick<ItineraryItem, 'cost_minor' | 'cost_currency'>[],
): string[] {
  const totals = new Map<string, number>();
  for (const item of items) {
    if (item.cost_minor !== null && item.cost_currency !== null) {
      totals.set(item.cost_currency, (totals.get(item.cost_currency) ?? 0) + item.cost_minor);
    }
  }
  return [...totals].map(([currency, minor]) => formatMoney(minor, currency));
}

export function itemCountLabel(count: number, mode: 'day' | 'ideas'): string {
  return mode === 'ideas' ? `${count} fikir` : `${count} etkinlik`;
}
