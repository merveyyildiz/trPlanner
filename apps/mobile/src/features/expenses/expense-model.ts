import {
  currencyFractionDigits,
  fromMinorUnits,
  totalsByCurrency,
  type CurrencyTotal,
  type ExpenseCategory,
} from '@trplanner/shared';

import { formatMoney } from '@/features/itinerary/item-format';
import { formatDate, formatWeekday } from '@/features/trips/format';

import type { Expense } from './types';

// Pure presentation helpers for the expenses tab (UX spec S2, S3, S7, accessibility). Nothing here
// converts or merges currencies: every list of amounts is one entry per currency.

export type ExpenseGroupKind = 'after' | 'day' | 'before' | 'undated';

export interface ExpenseGroup {
  key: string;
  kind: ExpenseGroupKind;
  /** `YYYY-MM-DD` for a day group, null for the others. */
  date: string | null;
  title: string;
  totals: CurrencyTotal[];
  data: Expense[];
}

export interface TripDayRef {
  date: string;
  /** 1-based position in the trip. */
  index: number;
}

/** `Gün 3 · 14 May Per`. */
export function dayGroupTitle(date: string, index: number | null): string {
  const label = `${formatDate(date, false)} ${formatWeekday(date)}`;
  return index === null ? label : `Gün ${index} · ${label}`;
}

/** Currency blocks: most expenses first, then by code. Presentation order only. */
export function orderedTotals(expenses: readonly Expense[]): (CurrencyTotal & { count: number })[] {
  const counts = new Map<string, number>();
  for (const expense of expenses) {
    counts.set(expense.currency, (counts.get(expense.currency) ?? 0) + 1);
  }
  return totalsByCurrency(expenses)
    .map((total) => ({ ...total, count: counts.get(total.currency) ?? 0 }))
    .sort((a, b) => (b.count !== a.count ? b.count - a.count : a.currency < b.currency ? -1 : 1));
}

/**
 * Groups for the `Günler` list: after the trip, trip days (newest first), before the trip, undated.
 * Only groups that hold expenses exist. Input order inside a group is kept (the query already sorts
 * newest first).
 */
export function groupExpenses(
  expenses: readonly Expense[],
  days: readonly TripDayRef[],
): ExpenseGroup[] {
  const first = days.reduce<string | null>(
    (min, d) => (min === null || d.date < min ? d.date : min),
    null,
  );
  const last = days.reduce<string | null>(
    (max, d) => (max === null || d.date > max ? d.date : max),
    null,
  );
  const dayIndex = new Map(days.map((d) => [d.date, d.index]));

  const after: Expense[] = [];
  const before: Expense[] = [];
  const undated: Expense[] = [];
  const byDate = new Map<string, Expense[]>();
  for (const expense of expenses) {
    const date = expense.spent_on;
    if (date === null) undated.push(expense);
    else if (first !== null && date < first) before.push(expense);
    else if (last !== null && date > last) after.push(expense);
    else byDate.set(date, [...(byDate.get(date) ?? []), expense]);
  }

  const groups: ExpenseGroup[] = [];
  const push = (
    kind: ExpenseGroupKind,
    key: string,
    title: string,
    date: string | null,
    data: Expense[],
  ): void => {
    if (data.length === 0) return;
    groups.push({ key, kind, date, title, totals: orderedTotals(data), data });
  };
  push('after', 'after', 'Yolculuk sonrası', null, after);
  for (const date of [...byDate.keys()].sort().reverse()) {
    push(
      'day',
      date,
      dayGroupTitle(date, dayIndex.get(date) ?? null),
      date,
      byDate.get(date) ?? [],
    );
  }
  push('before', 'before', 'Yolculuk öncesi', null, before);
  push('undated', 'undated', 'Tarihsiz', null, undated);
  return groups;
}

/** `186,00 € · 4.500,00 HUF`; the order of `totals` is kept. */
export function formatTotalsLine(totals: readonly CurrencyTotal[]): string {
  return totals.map((t) => formatMoney(t.minor, t.currency)).join(' · ');
}

/** Delete-dialog list: `90,00 €, 1.500,00 ₺`; four or more currencies show two and a remainder. */
export function formatAmountList(totals: readonly CurrencyTotal[]): string {
  const parts = totals.map((t) => formatMoney(t.minor, t.currency));
  if (parts.length <= 3) return parts.join(', ');
  return `${parts.slice(0, 2).join(', ')} ve ${parts.length - 2} para birimi daha`;
}

// Turkish names for the currencies a Turkish traveller is likely to meet. Anything else is spelled
// letter by letter so a screen reader does not try to pronounce an ISO code as a word.
const CURRENCY_NAMES: Record<string, string> = {
  TRY: 'Türk lirası',
  EUR: 'avro',
  USD: 'Amerikan doları',
  GBP: 'İngiliz sterlini',
  JPY: 'Japon yeni',
  CHF: 'İsviçre frangı',
  HUF: 'Macar forinti',
  CZK: 'Çek korunası',
  PLN: 'Polonya zlotisi',
  RON: 'Romanya leyi',
  BGN: 'Bulgar levası',
  HRK: 'Hırvat kunası',
  SEK: 'İsveç kronu',
  NOK: 'Norveç kronu',
  DKK: 'Danimarka kronu',
  AED: 'BAE dirhemi',
  CAD: 'Kanada doları',
  AUD: 'Avustralya doları',
  CNY: 'Çin yuanı',
  KRW: 'Güney Kore wonu',
  THB: 'Tayland bahtı',
  RSD: 'Sırp dinarı',
  GEL: 'Gürcü larisi',
};

/** `1250,50 avro`: no grouping dots, decimal comma, the currency's name (UX spec, accessibility). */
export function spokenMoney(minor: number, currency: string): string {
  const plain = fromMinorUnits(minor, currency).replace('.', ',');
  const name = CURRENCY_NAMES[currency] ?? currency.split('').join(' ');
  return `${plain} ${name}`;
}

export function spokenAmountList(totals: readonly CurrencyTotal[]): string {
  return totals.map((t) => spokenMoney(t.minor, t.currency)).join(' ve ');
}

/** `&` is read as "ve" by screen readers. */
export function spokenCategory(label: string): string {
  return label.replace('&', 've');
}

/** `14 May Per`, with the year when the date is outside the trip. */
export function expenseDateLabel(date: string, withYear: boolean): string {
  return `${formatDate(date, withYear)} ${formatWeekday(date)}`;
}

/** Placeholder example by currency digits (UX spec S8). */
export function moneyPlaceholder(currency: string): string {
  switch (currencyFractionDigits(currency)) {
    case 0:
      return 'Örn. 12.500';
    case 3:
      return 'Örn. 1.250,500';
    case 4:
      return 'Örn. 1.250,5000';
    default:
      return 'Örn. 1.250,50';
  }
}

export function moneyHint(currency: string): string {
  switch (currencyFractionDigits(currency)) {
    case 0:
      return `${currency} kuruşsuz girilir: 12.500`;
    case 3:
      return `${currency} 3 ondalık hanelidir. 1.250 = 1,250 ${currency}. 1250 ${currency} için 1250 yaz.`;
    case 4:
      return `${currency} 4 ondalık hanelidir: 1.250,5000`;
    default:
      return 'Binlik için nokta, kuruş için virgül: 1.250,50';
  }
}

/** The category a linked record suggests: a fixed table, not a guess (UX spec F2). */
export function categoryForItemKind(kind: string): ExpenseCategory | null {
  switch (kind) {
    case 'transport':
      return 'transport';
    case 'meal':
      return 'food';
    case 'activity':
    case 'place':
      return 'activities';
    default:
      return null;
  }
}

/** `bağlı 2 harcama (90,00 €, 1.500,00 ₺)`; null when nothing is linked (delete dialogs, S7). */
export function linkedExpensesPhrase(summary: {
  count: number;
  totals: readonly CurrencyTotal[];
}): string | null {
  if (summary.count === 0) return null;
  return `bağlı ${summary.count} harcama (${formatAmountList(summary.totals)})`;
}

/** The second sentence that explains `Harcamaları koru ve sil`. */
export const KEEP_EXPENSES_NOTE =
  '"Harcamaları koru" dersen bağlantıları kaldırılır, harcamalar listede kalır.';

/** What a trip delete takes with it, for the expense part only: `12 harcama ve 3 bütçe`. */
export function tripExpenseCountsPhrase(counts: { expenses: number; budgets: number }): string {
  const parts: string[] = [];
  if (counts.expenses > 0) parts.push(`${counts.expenses} harcama`);
  if (counts.budgets > 0) parts.push(`${counts.budgets} bütçe`);
  return parts.join(' ve ');
}

/** Delete-dialog body for an item or transport leg; notes and expenses are named when present. */
export function itemDeleteMessage(
  title: string,
  notes: number,
  expenses: { count: number; totals: { currency: string; minor: number }[] },
): string {
  const base = `"${title}" bu cihazdan ve eşitlenince diğer cihazlardan kaldırılır.`;
  const phrase = linkedExpensesPhrase(expenses);
  if (phrase === null) return `${base}${notes > 0 ? ' Notları da silinir.' : ''}`;
  const lead =
    notes > 0 ? `Notları ve ${phrase}` : phrase.charAt(0).toUpperCase() + phrase.slice(1);
  return `${base} ${lead} da silinir. ${KEEP_EXPENSES_NOTE}`;
}

export function stayDeleteMessage(
  notes: number,
  expenses: { count: number; totals: { currency: string; minor: number }[] },
): string {
  const phrase = linkedExpensesPhrase(expenses);
  const parts = ['Giriş ve çıkış kayıtları'];
  if (notes > 0) parts.push(`${notes} not`);
  if (phrase !== null) parts.push(phrase);
  const list =
    parts.length === 1
      ? parts[0]
      : `${parts.slice(0, -1).join(', ')} ve ${parts[parts.length - 1]}`;
  const base = `${list} da silinir. Bu cihazdan ve eşitlenince diğer cihazlardan kaldırılır.`;
  return phrase === null ? base : `${base} ${KEEP_EXPENSES_NOTE}`;
}
