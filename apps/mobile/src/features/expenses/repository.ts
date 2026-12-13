import type { SQLiteDatabase } from 'expo-sqlite';
import { totalsByCurrency } from '@trplanner/shared';

import { SYNC_COLUMNS, upsertSql, valuesOf } from '@/features/data/sql';

import {
  targetColumns,
  type Expense,
  type ExpenseBudget,
  type ExpenseTarget,
  type LinkedExpenseSummary,
} from './types';

export const EXPENSE_COLUMNS = [
  'trip_id',
  'item_id',
  'stay_id',
  'category',
  'amount_minor',
  'currency',
  'spent_on',
  'title',
  'note',
  ...SYNC_COLUMNS,
] as const;

export const BUDGET_COLUMNS = [
  'trip_id',
  'category',
  'currency',
  'amount_minor',
  ...SYNC_COLUMNS,
] as const;

const UPSERT_EXPENSE = upsertSql('expenses', EXPENSE_COLUMNS);
const UPSERT_BUDGET = upsertSql('expense_budgets', BUDGET_COLUMNS);

// What a reader may see of an expense (ADR 0023): the expense is live, its trip is live and its
// linked item/stay (if any) is live. An item or stay delete queues NO expense delete: the server
// cascades, and "keep the updated item" brings the expenses back with it.
const VISIBLE = `
  SELECT e.* FROM expenses e
   WHERE e.deleted_at IS NULL
     AND EXISTS (SELECT 1 FROM trips t WHERE t.id = e.trip_id AND t.deleted_at IS NULL)
     AND (e.item_id IS NULL
          OR EXISTS (SELECT 1 FROM itinerary_items i WHERE i.id = e.item_id AND i.deleted_at IS NULL))
     AND (e.stay_id IS NULL
          OR EXISTS (SELECT 1 FROM stays s WHERE s.id = e.stay_id AND s.deleted_at IS NULL))`;

const VISIBLE_BUDGETS = `
  SELECT b.* FROM expense_budgets b
   WHERE b.deleted_at IS NULL
     AND EXISTS (SELECT 1 FROM trips t WHERE t.id = b.trip_id AND t.deleted_at IS NULL)`;

// spent_on desc with nulls last, then newest created first (plan: Order).
const EXPENSE_ORDER = 'ORDER BY (spent_on IS NULL) ASC, spent_on DESC, created_at DESC, id ASC';

// ---- reads (visible rows only) ------------------------------------------------------------

export function getExpensesForTrip(db: SQLiteDatabase, tripId: string): Promise<Expense[]> {
  return db.getAllAsync<Expense>(
    `SELECT * FROM (${VISIBLE}) WHERE trip_id = ? ${EXPENSE_ORDER}`,
    tripId,
  );
}

export function getExpensesForTarget(
  db: SQLiteDatabase,
  target: ExpenseTarget,
): Promise<Expense[]> {
  const column = target.kind === 'item' ? 'item_id' : 'stay_id';
  const id = target.kind === 'item' ? target.itemId : target.stayId;
  // `column` comes from the two literals above, never from input.
  return db.getAllAsync<Expense>(
    `SELECT * FROM (${VISIBLE}) WHERE ${column} = ? ${EXPENSE_ORDER}`,
    id,
  );
}

/** Count and per-currency sums of the visible expenses on a record (delete dialogs, sheet line). */
export async function getLinkedExpenseSummary(
  db: SQLiteDatabase,
  target: ExpenseTarget,
): Promise<LinkedExpenseSummary> {
  const rows = await getExpensesForTarget(db, target);
  return { count: rows.length, totals: totalsByCurrency(rows) };
}

export async function getVisibleExpenseById(
  db: SQLiteDatabase,
  id: string,
): Promise<Expense | null> {
  return db.getFirstAsync<Expense>(`SELECT * FROM (${VISIBLE}) WHERE id = ?`, id);
}

/** The expense exactly as stored (live only), for operations. */
export function getLiveExpense(db: SQLiteDatabase, id: string): Promise<Expense | null> {
  return db.getFirstAsync<Expense>(
    'SELECT * FROM expenses WHERE id = ? AND deleted_at IS NULL',
    id,
  );
}

/**
 * Expenses (and budgets) the user will lose with a trip delete: visible rows of the trip, for the
 * trip delete dialog.
 */
export async function getTripExpenseCounts(
  db: SQLiteDatabase,
  tripId: string,
): Promise<{ expenses: number; budgets: number }> {
  const e = await db.getFirstAsync<{ count: number }>(
    `SELECT COUNT(*) AS count FROM (${VISIBLE}) WHERE trip_id = ?`,
    tripId,
  );
  const b = await db.getFirstAsync<{ count: number }>(
    `SELECT COUNT(*) AS count FROM (${VISIBLE_BUDGETS}) WHERE trip_id = ?`,
    tripId,
  );
  return { expenses: e?.count ?? 0, budgets: b?.count ?? 0 };
}

/**
 * The expenses that "restore with my edits" would bring back for a deleted item/stay: rows still
 * live (cascade not pulled yet) and rows the cascade tombstoned together with the target (same
 * `deleted_at`). An expense the user deleted earlier keeps its own, different, tombstone.
 */
export function getRestorableExpenses(
  db: SQLiteDatabase,
  target: ExpenseTarget,
): Promise<Expense[]> {
  const [targetTable, column, id] =
    target.kind === 'item'
      ? (['itinerary_items', 'item_id', target.itemId] as const)
      : (['stays', 'stay_id', target.stayId] as const);
  // Table and column names come from the two literals above, never from input.
  return db.getAllAsync<Expense>(
    `SELECT * FROM expenses
      WHERE ${column} = ?
        AND (deleted_at IS NULL
             OR deleted_at = (SELECT deleted_at FROM ${targetTable} WHERE id = ?))
      ORDER BY created_at ASC, id ASC`,
    id,
    id,
  );
}

/** Count and sums for the conflict sheet's restore line (hidden linked expenses). */
export async function getRestorableExpenseSummary(
  db: SQLiteDatabase,
  target: ExpenseTarget,
): Promise<LinkedExpenseSummary> {
  const rows = await getRestorableExpenses(db, target);
  return { count: rows.length, totals: totalsByCurrency(rows) };
}

export interface ExpenseSummaryInput {
  expenses: Expense[];
  budgets: ExpenseBudget[];
  /** Live trip day dates, ascending. */
  dates: string[];
}

/** Everything the summary functions need, in one read. */
export async function getExpenseSummaryInput(
  db: SQLiteDatabase,
  tripId: string,
): Promise<ExpenseSummaryInput> {
  const expenses = await getExpensesForTrip(db, tripId);
  const budgets = await getBudgetsForTrip(db, tripId);
  const days = await db.getAllAsync<{ date: string }>(
    'SELECT date FROM trip_days WHERE trip_id = ? AND deleted_at IS NULL ORDER BY date ASC',
    tripId,
  );
  return { expenses, budgets, dates: days.map((d) => d.date) };
}

// ---- budgets ------------------------------------------------------------------------------

export function getBudgetsForTrip(db: SQLiteDatabase, tripId: string): Promise<ExpenseBudget[]> {
  return db.getAllAsync<ExpenseBudget>(
    `SELECT * FROM (${VISIBLE_BUDGETS}) WHERE trip_id = ? ORDER BY id ASC`,
    tripId,
  );
}

export function getLiveBudget(db: SQLiteDatabase, id: string): Promise<ExpenseBudget | null> {
  return db.getFirstAsync<ExpenseBudget>(
    'SELECT * FROM expense_budgets WHERE id = ? AND deleted_at IS NULL',
    id,
  );
}

export function getVisibleBudgetById(
  db: SQLiteDatabase,
  id: string,
): Promise<ExpenseBudget | null> {
  return db.getFirstAsync<ExpenseBudget>(`SELECT * FROM (${VISIBLE_BUDGETS}) WHERE id = ?`, id);
}

/** Live budgets of the trip with this exact (category, currency): more than one = a duplicate. */
export function getBudgetsForKey(
  db: SQLiteDatabase,
  tripId: string,
  category: string,
  currency: string,
): Promise<ExpenseBudget[]> {
  return db.getAllAsync<ExpenseBudget>(
    `SELECT * FROM (${VISIBLE_BUDGETS}) WHERE trip_id = ? AND category = ? AND currency = ?
      ORDER BY id ASC`,
    tripId,
    category,
    currency,
  );
}

// ---- writes (callers own the transaction) -------------------------------------------------

export async function upsertExpense(db: SQLiteDatabase, expense: Expense): Promise<void> {
  await db.runAsync(UPSERT_EXPENSE, valuesOf(expense, EXPENSE_COLUMNS));
}

export async function upsertBudget(db: SQLiteDatabase, budget: ExpenseBudget): Promise<void> {
  await db.runAsync(UPSERT_BUDGET, valuesOf(budget, BUDGET_COLUMNS));
}

export async function softDeleteExpense(
  db: SQLiteDatabase,
  id: string,
  now: string,
): Promise<void> {
  await db.runAsync(
    'UPDATE expenses SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL',
    now,
    now,
    id,
  );
}

export async function softDeleteBudget(db: SQLiteDatabase, id: string, now: string): Promise<void> {
  await db.runAsync(
    'UPDATE expense_budgets SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL',
    now,
    now,
    id,
  );
}

export { targetColumns };
