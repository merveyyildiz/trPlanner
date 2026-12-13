import { EXPENSE_CATEGORIES, type ExpenseCategory } from '../contracts/expenses.js';
import { sumMinor } from '../domain/money.js';

// Pure expense summaries (ADR 0023). Every function groups by currency FIRST: amounts of
// different currencies are never added, converted or compared.

/** The fields the summaries read; wire rows and SQLite rows fit structurally. */
export interface ExpenseLike {
  category: ExpenseCategory;
  amount_minor: number;
  currency: string;
  spent_on: string | null;
}

export interface CurrencyTotal {
  currency: string;
  minor: number;
}

export interface CategoryTotal extends CurrencyTotal {
  category: ExpenseCategory;
  count: number;
}

export interface DayTotals {
  date: string;
  totals: CurrencyTotal[];
}

export interface DailyTotals {
  /** Every trip day (ascending), also days without spending (empty totals). */
  days: DayTotals[];
  /** `spent_on` earlier than the first trip day. */
  before: CurrencyTotal[];
  /** `spent_on` later than the last trip day. */
  after: CurrencyTotal[];
  /** `spent_on` is null. */
  undated: CurrencyTotal[];
}

function byCurrency(expenses: readonly ExpenseLike[]): CurrencyTotal[] {
  const groups = new Map<string, number[]>();
  for (const e of expenses) {
    const list = groups.get(e.currency);
    if (list) list.push(e.amount_minor);
    else groups.set(e.currency, [e.amount_minor]);
  }
  return [...groups.entries()]
    .map(([currency, values]) => ({ currency, minor: sumMinor(values) }))
    .sort((a, b) => (a.currency < b.currency ? -1 : a.currency > b.currency ? 1 : 0));
}

/** One total per currency, ordered by currency code. */
export function totalsByCurrency(expenses: readonly ExpenseLike[]): CurrencyTotal[] {
  return byCurrency(expenses);
}

/**
 * Totals per calendar day (a plain `YYYY-MM-DD` string comparison, no timezone math). `tripDays`
 * are the trip's day dates; a `spent_on` strictly between the first and last day that is not in the
 * list still gets its own day entry, so no spending disappears.
 */
export function dailyTotals(
  expenses: readonly ExpenseLike[],
  tripDays: readonly string[],
): DailyTotals {
  const dates = [...new Set(tripDays)].sort();
  const first = dates[0];
  const last = dates[dates.length - 1];

  const dayGroups = new Map<string, ExpenseLike[]>(dates.map((d) => [d, []]));
  const before: ExpenseLike[] = [];
  const after: ExpenseLike[] = [];
  const undated: ExpenseLike[] = [];

  for (const e of expenses) {
    const date = e.spent_on;
    if (date === null) undated.push(e);
    else if (first === undefined || last === undefined) after.push(e);
    else if (date < first) before.push(e);
    else if (date > last) after.push(e);
    else {
      const list = dayGroups.get(date);
      if (list) list.push(e);
      else dayGroups.set(date, [e]);
    }
  }

  return {
    days: [...dayGroups.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([date, list]) => ({ date, totals: byCurrency(list) })),
    before: byCurrency(before),
    after: byCurrency(after),
    undated: byCurrency(undated),
  };
}

/** Totals per (category, currency), ordered by category enum order then currency code. */
export function categoryBreakdown(expenses: readonly ExpenseLike[]): CategoryTotal[] {
  const result: CategoryTotal[] = [];
  for (const category of EXPENSE_CATEGORIES) {
    const inCategory = expenses.filter((e) => e.category === category);
    for (const total of byCurrency(inCategory)) {
      result.push({
        category,
        currency: total.currency,
        minor: total.minor,
        count: inCategory.filter((e) => e.currency === total.currency).length,
      });
    }
  }
  return result;
}
