import { useMemo } from 'react';

import { useDbQuery } from '@/features/data/use-db-query';
import { getItemsByTripId } from '@/features/itinerary/repository';
import type { ItineraryItem } from '@/features/itinerary/types';
import { getStaysByTripId } from '@/features/stays/repository';
import type { Stay } from '@/features/stays/types';
import type { TripDay } from '@/features/trips/trip-types';

import { categoryForItemKind, dayGroupTitle } from './expense-model';
import type { ExpenseCategory } from '@trplanner/shared';
import { expenseTargetKey, type ExpenseTarget } from './types';

// What an expense can be linked to, and what picking it pre-fills (UX spec F2, S4.2).

export interface LinkOption {
  key: string;
  target: ExpenseTarget;
  title: string;
  /** `Ulaşım`, `Konaklama`, `Gün 3 · 14 May Per`, `Fikirler`. */
  section: string;
  sectionOrder: number;
  /** `YYYY-MM-DD` the expense date defaults to, when the record has one. */
  date: string | null;
  category: ExpenseCategory | null;
  costMinor: number | null;
  costCurrency: string | null;
  /** Lower-case, diacritic-free text the search matches against. */
  searchText: string;
}

const TURKISH_FOLD: Record<string, string> = {
  ı: 'i',
  İ: 'i',
  ş: 's',
  ğ: 'g',
  ü: 'u',
  ö: 'o',
  ç: 'c',
};

export function foldText(text: string): string {
  return text
    .replace(/[ıİşğüöçŞĞÜÖÇ]/g, (ch) => TURKISH_FOLD[ch.toLowerCase()] ?? ch)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function buildLinkOptions(
  items: readonly ItineraryItem[],
  stays: readonly Stay[],
  days: readonly TripDay[],
): LinkOption[] {
  const sorted = [...days].sort((a, b) => (a.date < b.date ? -1 : 1));
  const dayById = new Map(sorted.map((day, i) => [day.id, { day, index: i + 1 }]));
  const options: LinkOption[] = [];

  for (const stay of stays) {
    options.push({
      key: expenseTargetKey({ kind: 'stay', stayId: stay.id }),
      target: { kind: 'stay', stayId: stay.id },
      title: stay.name,
      section: 'Konaklama',
      sectionOrder: 1,
      date: stay.check_in_date,
      category: 'accommodation',
      costMinor: stay.cost_minor,
      costCurrency: stay.cost_currency,
      searchText: foldText(stay.name),
    });
  }

  for (const item of items) {
    if (item.kind === 'note' || item.kind === 'stay_event') continue;
    const target: ExpenseTarget = { kind: 'item', itemId: item.id };
    const base = {
      key: expenseTargetKey(target),
      target,
      title: item.title,
      category: categoryForItemKind(item.kind),
      costMinor: item.cost_minor,
      costCurrency: item.cost_currency,
      searchText: foldText(item.title),
    };
    if (item.kind === 'transport') {
      options.push({
        ...base,
        section: 'Ulaşım',
        sectionOrder: 0,
        date: item.start_local?.slice(0, 10) ?? dayById.get(item.day_id ?? '')?.day.date ?? null,
      });
      continue;
    }
    const entry = item.day_id === null ? undefined : dayById.get(item.day_id);
    options.push({
      ...base,
      section: entry === undefined ? 'Fikirler' : dayGroupTitle(entry.day.date, entry.index),
      sectionOrder: entry === undefined ? 100_000 : 10 + entry.index,
      date: entry?.day.date ?? null,
    });
  }
  return options;
}

export function useLinkOptions(
  tripId: string,
  days: readonly TripDay[],
): { options: LinkOption[]; loading: boolean; error: Error | null; refresh: () => void } {
  const query = useDbQuery(
    async (db) => {
      const [items, stays] = await Promise.all([
        getItemsByTripId(db, tripId),
        getStaysByTripId(db, tripId),
      ]);
      return { items, stays };
    },
    [tripId],
  );
  const options = useMemo(
    () => (query.data === null ? [] : buildLinkOptions(query.data.items, query.data.stays, days)),
    [query.data, days],
  );
  return { options, loading: query.loading, error: query.error, refresh: query.refresh };
}
