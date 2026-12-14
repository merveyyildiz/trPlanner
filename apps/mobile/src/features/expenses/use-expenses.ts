import { useMemo } from 'react';
import type { SQLiteDatabase } from 'expo-sqlite';
import {
  budgetProgress,
  categoryBreakdown,
  dailyTotals,
  effectiveBudgets,
  totalsByCurrency,
  type BudgetSummary,
  type CategoryTotal,
  type CurrencyTotal,
  type DailyTotals,
  type DuplicateBudget,
} from '@trplanner/shared';

import { useDbQuery } from '@/features/data/use-db-query';
import { CONFLICT_MARKER } from '@/features/trips/trip-types';

import {
  getBudgetsForTrip,
  getExpenseSummaryInput,
  getExpensesForTarget,
  getExpensesForTrip,
  getLinkedExpenseSummary,
  getRestorableExpenseSummary,
  getTripExpenseCounts,
  getVisibleBudgetById,
  getVisibleExpenseById,
} from './repository';
import {
  expenseTargetKey,
  type Expense,
  type ExpenseBudget,
  type ExpenseTarget,
  type LinkedExpenseSummary,
} from './types';

// UI reads from SQLite only; writes go through ./operations and ./budgets.

const EMPTY_SUMMARY: LinkedExpenseSummary = { count: 0, totals: [] };
const EMPTY_IDS: ReadonlySet<string> = new Set();

interface QueryState {
  loading: boolean;
  error: Error | null;
  refresh: () => void;
}

/** The trip's visible expenses, ordered by `spent_on` desc (undated last), then newest first. */
export function useExpenses(tripId: string): QueryState & { expenses: Expense[] } {
  const query = useDbQuery((db) => getExpensesForTrip(db, tripId), [tripId]);
  return {
    expenses: query.data ?? [],
    loading: query.loading,
    error: query.error,
    refresh: query.refresh,
  };
}

/** The visible expenses linked to one item or stay. */
export function useExpensesForTarget(target: ExpenseTarget): QueryState & { expenses: Expense[] } {
  const query = useDbQuery((db) => getExpensesForTarget(db, target), [expenseTargetKey(target)]);
  return {
    expenses: query.data ?? [],
    loading: query.loading,
    error: query.error,
    refresh: query.refresh,
  };
}

/** One expense for its editor; null once it is deleted (here or elsewhere) or its parent is. */
export function useExpense(expenseId: string | null): {
  expense: Expense | null;
  loading: boolean;
  error: Error | null;
} {
  const query = useDbQuery(
    async (db) => (expenseId === null ? null : getVisibleExpenseById(db, expenseId)),
    [expenseId],
  );
  return { expense: query.data ?? null, loading: query.loading, error: query.error };
}

/** Count and per-currency sums of the expenses on a record (detail sheets, delete dialogs). */
export function useLinkedExpenseSummary(
  target: ExpenseTarget,
): QueryState & { summary: LinkedExpenseSummary } {
  const query = useDbQuery((db) => getLinkedExpenseSummary(db, target), [expenseTargetKey(target)]);
  return {
    summary: query.data ?? EMPTY_SUMMARY,
    loading: query.loading,
    error: query.error,
    refresh: query.refresh,
  };
}

/** The hidden linked expenses "restore with my edits" would bring back (conflict sheet line). */
export function useRestorableExpenseSummary(
  target: ExpenseTarget,
): QueryState & { summary: LinkedExpenseSummary } {
  const query = useDbQuery(
    (db) => getRestorableExpenseSummary(db, target),
    [expenseTargetKey(target)],
  );
  return {
    summary: query.data ?? EMPTY_SUMMARY,
    loading: query.loading,
    error: query.error,
    refresh: query.refresh,
  };
}

/** What a trip delete takes with it (trip delete dialog). */
export function useTripExpenseCounts(
  tripId: string,
): QueryState & { counts: { expenses: number; budgets: number } } {
  const query = useDbQuery((db) => getTripExpenseCounts(db, tripId), [tripId]);
  return {
    counts: query.data ?? { expenses: 0, budgets: 0 },
    loading: query.loading,
    error: query.error,
    refresh: query.refresh,
  };
}

/** The trip's budgets as stored (duplicates included); see `useExpenseSummary` for the effective set. */
export function useBudgets(tripId: string): QueryState & {
  budgets: ExpenseBudget[];
  effective: ExpenseBudget[];
  duplicates: DuplicateBudget[];
} {
  const query = useDbQuery((db) => getBudgetsForTrip(db, tripId), [tripId]);
  const budgets = query.data ?? [];
  const resolved = useMemo(() => effectiveBudgets(budgets), [budgets]);
  return {
    budgets,
    effective: resolved.effective,
    duplicates: resolved.duplicates,
    loading: query.loading,
    error: query.error,
    refresh: query.refresh,
  };
}

/** One budget for its editor; null once deleted. */
export function useBudget(budgetId: string | null): {
  budget: ExpenseBudget | null;
  loading: boolean;
  error: Error | null;
} {
  const query = useDbQuery(
    async (db) => (budgetId === null ? null : getVisibleBudgetById(db, budgetId)),
    [budgetId],
  );
  return { budget: query.data ?? null, loading: query.loading, error: query.error };
}

export interface ExpenseSummary {
  expenses: Expense[];
  /** One total per currency; never merged. */
  totals: CurrencyTotal[];
  daily: DailyTotals;
  categories: CategoryTotal[];
  budgets: {
    /** One per (category, currency): the smallest id wins. */
    effective: ExpenseBudget[];
    duplicates: DuplicateBudget[];
  } & BudgetSummary<ExpenseBudget>;
}

/** One read, then the shared pure functions: everything the expenses screen shows. */
export function useExpenseSummary(tripId: string): QueryState & { summary: ExpenseSummary | null } {
  const query = useDbQuery((db) => getExpenseSummaryInput(db, tripId), [tripId]);
  const input = query.data;
  const summary = useMemo<ExpenseSummary | null>(() => {
    if (input === null) return null;
    const { effective, duplicates } = effectiveBudgets(input.budgets);
    return {
      expenses: input.expenses,
      totals: totalsByCurrency(input.expenses),
      daily: dailyTotals(input.expenses, input.dates),
      categories: categoryBreakdown(input.expenses),
      budgets: { effective, duplicates, ...budgetProgress(effective, input.expenses) },
    };
  }, [input]);
  return { summary, loading: query.loading, error: query.error, refresh: query.refresh };
}

async function getPendingIds(db: SQLiteDatabase, entity: string): Promise<Set<string>> {
  const rows = await db.getAllAsync<{ entity_id: string }>(
    `SELECT DISTINCT entity_id FROM outbox
     WHERE entity = ? AND (last_error IS NULL OR last_error != ?)`,
    entity,
    CONFLICT_MARKER,
  );
  return new Set(rows.map((row) => row.entity_id));
}

/** Ids of expenses with an unsent local change ("Henüz eşitlenmedi"). */
export function getPendingExpenseIds(db: SQLiteDatabase): Promise<Set<string>> {
  return getPendingIds(db, 'expenses');
}

export function usePendingExpenseIds(): ReadonlySet<string> {
  const query = useDbQuery(getPendingExpenseIds, []);
  return query.data ?? EMPTY_IDS;
}

export function usePendingBudgetIds(): ReadonlySet<string> {
  const query = useDbQuery((db) => getPendingIds(db, 'expense_budgets'), []);
  return query.data ?? EMPTY_IDS;
}

/** Ids of expenses whose queued change hit an unresolved conflict (row line "Çakışma var"). */
export function useConflictedExpenseIds(): ReadonlySet<string> {
  const query = useDbQuery(async (db) => {
    const rows = await db.getAllAsync<{ entity_id: string }>(
      `SELECT DISTINCT entity_id FROM outbox WHERE entity = 'expenses' AND last_error = ?`,
      CONFLICT_MARKER,
    );
    return new Set(rows.map((row) => row.entity_id));
  }, []);
  return query.data ?? EMPTY_IDS;
}

/** Like `useLinkedExpenseSummary`, for a delete dialog that has no target until it opens. */
export function useLinkedExpenseSummaryFor(target: ExpenseTarget | null): LinkedExpenseSummary {
  const query = useDbQuery(
    async (db) => (target === null ? EMPTY_SUMMARY : getLinkedExpenseSummary(db, target)),
    [expenseTargetKey(target)],
  );
  return query.data ?? EMPTY_SUMMARY;
}

/** Like `useRestorableExpenseSummary`, for a sheet whose group may not be an item or a stay. */
export function useRestorableExpenseSummaryFor(target: ExpenseTarget | null): LinkedExpenseSummary {
  const query = useDbQuery(
    async (db) => (target === null ? EMPTY_SUMMARY : getRestorableExpenseSummary(db, target)),
    [expenseTargetKey(target)],
  );
  return query.data ?? EMPTY_SUMMARY;
}
