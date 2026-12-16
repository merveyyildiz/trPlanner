import { EXPENSE_CATEGORIES, type ExpenseCategory } from '@trplanner/shared';

import type { Expense } from './types';

export interface CategoryShare {
  category: ExpenseCategory;
  minor: number;
  /** Share of the currency's total, one decimal (33.7). */
  percent: number;
}

/**
 * Spending per category inside ONE currency, largest first. Shares are never computed across
 * currencies (ADR 0023: amounts are not converted), so the caller picks the currency.
 */
export function categoryShares(expenses: readonly Expense[], currency: string): CategoryShare[] {
  const sums = new Map<ExpenseCategory, number>();
  let total = 0;
  for (const expense of expenses) {
    if (expense.currency !== currency || expense.amount_minor <= 0) continue;
    sums.set(expense.category, (sums.get(expense.category) ?? 0) + expense.amount_minor);
    total += expense.amount_minor;
  }
  if (total === 0) return [];
  return EXPENSE_CATEGORIES.filter((category) => sums.has(category))
    .map((category) => {
      const minor = sums.get(category) ?? 0;
      return { category, minor, percent: Math.round((minor / total) * 1000) / 10 };
    })
    .sort((a, b) => b.minor - a.minor);
}

/** `61,8` style percent for the Turkish UI. */
export function formatPercent(percent: number): string {
  return `%${String(percent).replace('.', ',')}`;
}
