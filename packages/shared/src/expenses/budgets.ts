import { EXPENSE_CATEGORIES, type ExpenseCategory } from '../contracts/expenses.js';
import { sumMinor } from '../domain/money.js';
import type { CurrencyTotal, ExpenseLike } from './totals.js';

// Budget rules (ADR 0023): one budget per (trip, category, currency). The server accepts
// duplicates (two offline devices); the device uses the earliest one (smallest UUIDv7 id) and
// reports the rest. A budget is compared only with expenses of the same category AND currency.

export interface BudgetLike {
  id: string;
  category: ExpenseCategory;
  currency: string;
  amount_minor: number;
}

export interface DuplicateBudget {
  category: ExpenseCategory;
  currency: string;
  keptId: string;
  extraIds: string[];
}

export interface EffectiveBudgets<B extends BudgetLike> {
  /** One budget per (category, currency), ordered by category enum order then currency. */
  effective: B[];
  duplicates: DuplicateBudget[];
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function effectiveBudgets<B extends BudgetLike>(budgets: readonly B[]): EffectiveBudgets<B> {
  const groups = new Map<string, B[]>();
  for (const b of budgets) {
    const key = `${b.category}|${b.currency}`;
    const list = groups.get(key);
    if (list) list.push(b);
    else groups.set(key, [b]);
  }
  const effective: B[] = [];
  const duplicates: DuplicateBudget[] = [];
  for (const list of groups.values()) {
    const [kept, ...extra] = [...list].sort((a, b) => cmp(a.id, b.id)) as [B, ...B[]];
    effective.push(kept);
    if (extra.length > 0) {
      duplicates.push({
        category: kept.category,
        currency: kept.currency,
        keptId: kept.id,
        extraIds: extra.map((b) => b.id),
      });
    }
  }
  const order = (b: BudgetLike): number => EXPENSE_CATEGORIES.indexOf(b.category);
  effective.sort((a, b) => order(a) - order(b) || cmp(a.currency, b.currency));
  duplicates.sort(
    (a, b) =>
      EXPENSE_CATEGORIES.indexOf(a.category) - EXPENSE_CATEGORIES.indexOf(b.category) ||
      cmp(a.currency, b.currency),
  );
  return { effective, duplicates };
}

export interface BudgetProgress<B extends BudgetLike> {
  budget: B;
  spentMinor: number;
  /** `amount - spent`; negative when over. */
  remainingMinor: number;
  /** Strictly more than the budget; spending exactly the budget is not over. */
  over: boolean;
}

export interface OtherCurrencySpend {
  category: ExpenseCategory;
  /** Spending in this category in currencies that have no budget here ("not in the budget"). */
  totals: CurrencyTotal[];
}

export interface BudgetSummary<B extends BudgetLike> {
  progress: BudgetProgress<B>[];
  /** Only categories that have at least one budget and uncovered spending. */
  otherCurrencySpend: OtherCurrencySpend[];
}

export function budgetProgress<B extends BudgetLike>(
  effective: readonly B[],
  expenses: readonly ExpenseLike[],
): BudgetSummary<B> {
  const progress = effective.map((budget) => {
    const spentMinor = sumMinor(
      expenses
        .filter((e) => e.category === budget.category && e.currency === budget.currency)
        .map((e) => e.amount_minor),
    );
    return {
      budget,
      spentMinor,
      remainingMinor: budget.amount_minor - spentMinor,
      over: spentMinor > budget.amount_minor,
    };
  });

  const otherCurrencySpend: OtherCurrencySpend[] = [];
  for (const category of EXPENSE_CATEGORIES) {
    const budgeted = new Set(
      effective.filter((b) => b.category === category).map((b) => b.currency),
    );
    if (budgeted.size === 0) continue;
    const groups = new Map<string, number[]>();
    for (const e of expenses) {
      if (e.category !== category || budgeted.has(e.currency)) continue;
      const list = groups.get(e.currency);
      if (list) list.push(e.amount_minor);
      else groups.set(e.currency, [e.amount_minor]);
    }
    if (groups.size === 0) continue;
    otherCurrencySpend.push({
      category,
      totals: [...groups.entries()]
        .map(([currency, values]) => ({ currency, minor: sumMinor(values) }))
        .sort((a, b) => cmp(a.currency, b.currency)),
    });
  }
  return { progress, otherCurrencySpend };
}
