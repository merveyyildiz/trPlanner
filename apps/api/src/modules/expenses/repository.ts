import { and, asc, eq, gt, isNull, sql } from 'drizzle-orm';
import {
  expenseBudgets,
  expenses,
  type ExpenseBudgetRow,
  type ExpenseRow,
} from '../../db/schema.js';
import type { Db } from '../../db/types.js';

// Every function takes userId first and filters by it; there is no unscoped read.

type ExpenseInsert = typeof expenses.$inferInsert;
type BudgetInsert = typeof expenseBudgets.$inferInsert;
// trip_id is immutable.
type ExpenseChanges = Partial<
  Pick<
    ExpenseInsert,
    | 'category'
    | 'amountMinor'
    | 'currency'
    | 'itemId'
    | 'stayId'
    | 'spentOn'
    | 'title'
    | 'note'
    | 'deletedAt'
  >
>;
// Category and currency of a budget are immutable.
type BudgetChanges = Partial<Pick<BudgetInsert, 'amountMinor' | 'deletedAt'>>;

// Includes tombstones: sync needs to see deleted rows to report conflicts.
export async function findExpenseById(
  db: Db,
  userId: string,
  id: string,
): Promise<ExpenseRow | undefined> {
  const [row] = await db
    .select()
    .from(expenses)
    .where(and(eq(expenses.userId, userId), eq(expenses.id, id)))
    .limit(1);
  return row;
}

type TargetColumn = 'tripId' | 'itemId' | 'stayId';

// One query per target kind; the column set is closed, so there is no dynamic SQL.
export async function findLiveExpensesByTarget(
  db: Db,
  userId: string,
  column: TargetColumn,
  targetId: string,
): Promise<ExpenseRow[]> {
  return db
    .select()
    .from(expenses)
    .where(
      and(eq(expenses.userId, userId), eq(expenses[column], targetId), isNull(expenses.deletedAt)),
    )
    .orderBy(asc(expenses.id));
}

export async function insertExpense(
  db: Db,
  userId: string,
  values: Omit<ExpenseInsert, 'userId' | 'version' | 'serverSeq'>,
  serverSeq: number,
): Promise<ExpenseRow | undefined> {
  const [row] = await db
    .insert(expenses)
    .values({ ...values, userId, version: 1, serverSeq })
    .onConflictDoNothing()
    .returning();
  return row;
}

export async function updateExpense(
  db: Db,
  userId: string,
  id: string,
  expectedVersion: number,
  changes: ExpenseChanges,
  serverSeq: number,
): Promise<ExpenseRow | undefined> {
  const [row] = await db
    .update(expenses)
    .set({
      ...changes,
      serverSeq,
      updatedAt: sql`now()`,
      version: sql`${expenses.version} + 1`,
    })
    .where(
      and(eq(expenses.id, id), eq(expenses.userId, userId), eq(expenses.version, expectedVersion)),
    )
    .returning();
  return row;
}

export async function listExpenseChangesSince(
  db: Db,
  userId: string,
  cursor: number,
  limit: number,
): Promise<ExpenseRow[]> {
  return db
    .select()
    .from(expenses)
    .where(and(eq(expenses.userId, userId), gt(expenses.serverSeq, cursor)))
    .orderBy(asc(expenses.serverSeq))
    .limit(limit);
}

// ---- budgets ---------------------------------------------------------------------------

export async function findBudgetById(
  db: Db,
  userId: string,
  id: string,
): Promise<ExpenseBudgetRow | undefined> {
  const [row] = await db
    .select()
    .from(expenseBudgets)
    .where(and(eq(expenseBudgets.userId, userId), eq(expenseBudgets.id, id)))
    .limit(1);
  return row;
}

export async function findLiveBudgetsByTrip(
  db: Db,
  userId: string,
  tripId: string,
): Promise<ExpenseBudgetRow[]> {
  return db
    .select()
    .from(expenseBudgets)
    .where(
      and(
        eq(expenseBudgets.userId, userId),
        eq(expenseBudgets.tripId, tripId),
        isNull(expenseBudgets.deletedAt),
      ),
    )
    .orderBy(asc(expenseBudgets.id));
}

export async function insertBudget(
  db: Db,
  userId: string,
  values: Omit<BudgetInsert, 'userId' | 'version' | 'serverSeq'>,
  serverSeq: number,
): Promise<ExpenseBudgetRow | undefined> {
  const [row] = await db
    .insert(expenseBudgets)
    .values({ ...values, userId, version: 1, serverSeq })
    .onConflictDoNothing()
    .returning();
  return row;
}

export async function updateBudget(
  db: Db,
  userId: string,
  id: string,
  expectedVersion: number,
  changes: BudgetChanges,
  serverSeq: number,
): Promise<ExpenseBudgetRow | undefined> {
  const [row] = await db
    .update(expenseBudgets)
    .set({
      ...changes,
      serverSeq,
      updatedAt: sql`now()`,
      version: sql`${expenseBudgets.version} + 1`,
    })
    .where(
      and(
        eq(expenseBudgets.id, id),
        eq(expenseBudgets.userId, userId),
        eq(expenseBudgets.version, expectedVersion),
      ),
    )
    .returning();
  return row;
}

export async function listBudgetChangesSince(
  db: Db,
  userId: string,
  cursor: number,
  limit: number,
): Promise<ExpenseBudgetRow[]> {
  return db
    .select()
    .from(expenseBudgets)
    .where(and(eq(expenseBudgets.userId, userId), gt(expenseBudgets.serverSeq, cursor)))
    .orderBy(asc(expenseBudgets.serverSeq))
    .limit(limit);
}
