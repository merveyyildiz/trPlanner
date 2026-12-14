import {
  EXPENSE_CATEGORIES,
  sumMinor,
  type BudgetProgress,
  type CurrencyTotal,
  type ExpenseCategory,
} from '@trplanner/shared';

import type { ExpenseSummary } from './use-expenses';
import type { ExpenseBudget } from './types';

// Pure rows for the `Kategoriler` view (UX spec S3). Amounts stay per currency.

export interface BudgetLine extends BudgetProgress<ExpenseBudget> {
  /** Another live budget with the same key exists (F5): the UI warns, nothing is merged. */
  duplicate: boolean;
}

export interface CategoryRow {
  category: ExpenseCategory;
  spent: CurrencyTotal[];
  hasSpending: boolean;
  budgets: BudgetLine[];
  /** Spending in currencies without a budget in this category; only when it has a budget. */
  outsideBudget: CurrencyTotal[];
}

export interface TotalBudgetLine {
  currency: string;
  spentMinor: number;
  budgetMinor: number;
}

export interface CategoryView {
  rows: CategoryRow[];
  /** Categories with neither spending nor a budget (footer text). */
  omitted: number;
  totalBudgets: TotalBudgetLine[];
}

export function buildCategoryView(summary: ExpenseSummary): CategoryView {
  const duplicateKeys = new Set(
    summary.budgets.duplicates.map((d) => `${d.category}|${d.currency}`),
  );
  const rows: CategoryRow[] = [];
  for (const category of EXPENSE_CATEGORIES) {
    const spent = summary.categories
      .filter((c) => c.category === category)
      .map((c) => ({ currency: c.currency, minor: c.minor }));
    const budgets = summary.budgets.progress
      .filter((p) => p.budget.category === category)
      .map((p) => ({
        ...p,
        duplicate: duplicateKeys.has(`${p.budget.category}|${p.budget.currency}`),
      }));
    if (spent.length === 0 && budgets.length === 0) continue;
    const outsideBudget =
      summary.budgets.otherCurrencySpend.find((o) => o.category === category)?.totals ?? [];
    rows.push({ category, spent, hasSpending: spent.length > 0, budgets, outsideBudget });
  }

  const byCurrency = new Map<
    string,
    { spent: number[]; budget: number[]; categories: Set<string> }
  >();
  for (const progress of summary.budgets.progress) {
    const entry = byCurrency.get(progress.budget.currency) ?? {
      spent: [],
      budget: [],
      categories: new Set<string>(),
    };
    entry.spent.push(progress.spentMinor);
    entry.budget.push(progress.budget.amount_minor);
    entry.categories.add(progress.budget.category);
    byCurrency.set(progress.budget.currency, entry);
  }
  const totalBudgets = [...byCurrency.entries()]
    .filter(([, entry]) => entry.categories.size >= 2)
    .map(([currency, entry]) => ({
      currency,
      spentMinor: sumMinor(entry.spent),
      budgetMinor: sumMinor(entry.budget),
    }))
    .sort((a, b) => (a.currency < b.currency ? -1 : 1));

  return { rows, omitted: EXPENSE_CATEGORIES.length - rows.length, totalBudgets };
}
