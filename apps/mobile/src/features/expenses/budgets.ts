import type { SQLiteDatabase } from 'expo-sqlite';
import { randomUUID } from 'expo-crypto';
import {
  ExpenseBudgetCreatePatch,
  ExpenseBudgetUpdatePatch,
  type ExpenseCategory,
} from '@trplanner/shared';

import { emitLocalWrite } from '@/features/data/data-events';
import { runInTransaction } from '@/features/data/write-queue';
import {
  diffFields,
  enqueue,
  parseOrThrow,
  ValidationError,
} from '@/features/trips/mutation-helpers';

import { getBudgetsForKey, getLiveBudget, softDeleteBudget, upsertBudget } from './repository';
import type { ExpenseBudget } from './types';

export const BUDGET_MESSAGES = {
  duplicate: 'Bu kategori ve para birimi için zaten bir bütçe var.',
  notFound: 'Bütçe bulunamadı.',
} as const;

export interface BudgetKey {
  tripId: string;
  category: ExpenseCategory;
  currency: string;
}

async function insertBudget(
  tx: SQLiteDatabase,
  key: BudgetKey,
  amountMinor: number,
  now: string,
): Promise<string> {
  const id = randomUUID();
  const patch = parseOrThrow(ExpenseBudgetCreatePatch, {
    trip_id: key.tripId,
    category: key.category,
    currency: key.currency,
    amount_minor: amountMinor,
  });
  await upsertBudget(tx, {
    id,
    ...patch,
    version: 0,
    server_seq: 0,
    created_at: now,
    updated_at: now,
    deleted_at: null,
  });
  await enqueue(tx, {
    entity: 'expense_budgets',
    entityId: id,
    op: 'create',
    patch,
    baseVersion: 0,
    baseSnapshot: {},
    now,
  });
  return id;
}

async function writeAmount(
  tx: SQLiteDatabase,
  current: ExpenseBudget,
  amountMinor: number,
  now: string,
): Promise<boolean> {
  const patch = parseOrThrow(ExpenseBudgetUpdatePatch, { amount_minor: amountMinor });
  const { changed, snapshot } = diffFields<ExpenseBudget>(current, patch);
  if (Object.keys(changed).length === 0) return false;
  await upsertBudget(tx, { ...current, ...changed, updated_at: now });
  await enqueue(tx, {
    entity: 'expense_budgets',
    entityId: current.id,
    op: 'update',
    patch: changed,
    baseVersion: current.version,
    baseSnapshot: snapshot,
    now,
  });
  return true;
}

/**
 * Adds a budget. Refuses a second live budget for the same (trip, category, currency); the server
 * accepts both (ADR 0023, option C), so this is a device-only rule and the editor offers "edit".
 */
export async function createBudget(
  db: SQLiteDatabase,
  key: BudgetKey,
  amountMinor: number,
): Promise<string> {
  const now = new Date().toISOString();
  const id = await runInTransaction(db, async (tx) => {
    const existing = await getBudgetsForKey(tx, key.tripId, key.category, key.currency);
    if (existing.length > 0) throw new ValidationError(BUDGET_MESSAGES.duplicate);
    return insertBudget(tx, key, amountMinor, now);
  });
  emitLocalWrite();
  return id;
}

/** Category and currency are immutable server-side: only the amount is an update. */
export async function updateBudgetAmount(
  db: SQLiteDatabase,
  id: string,
  amountMinor: number,
): Promise<void> {
  const now = new Date().toISOString();
  const changed = await runInTransaction(db, async (tx) => {
    const current = await getLiveBudget(tx, id);
    if (current === null) throw new ValidationError(BUDGET_MESSAGES.notFound);
    return writeAmount(tx, current, amountMinor, now);
  });
  if (changed) emitLocalWrite();
}

export async function deleteBudget(db: SQLiteDatabase, id: string): Promise<void> {
  const now = new Date().toISOString();
  const deleted = await runInTransaction(db, async (tx) => {
    const budget = await getLiveBudget(tx, id);
    if (budget === null) return false;
    await softDeleteBudget(tx, id, now);
    await enqueue(tx, {
      entity: 'expense_budgets',
      entityId: id,
      op: 'delete',
      patch: {},
      baseVersion: budget.version,
      baseSnapshot: {},
      now,
    });
    return true;
  });
  if (deleted) emitLocalWrite();
}

/**
 * Editor "save" for an existing budget. Same category and currency: an amount update. A changed
 * category or currency is a delete + create in ONE local transaction (the key is immutable on the
 * server); a live budget already holding the new key is refused. Returns the id now in force.
 */
export async function replaceBudget(
  db: SQLiteDatabase,
  id: string,
  next: { category: ExpenseCategory; currency: string; amountMinor: number },
): Promise<string> {
  const now = new Date().toISOString();
  const result = await runInTransaction(db, async (tx) => {
    const current = await getLiveBudget(tx, id);
    if (current === null) throw new ValidationError(BUDGET_MESSAGES.notFound);
    if (current.category === next.category && current.currency === next.currency) {
      const changed = await writeAmount(tx, current, next.amountMinor, now);
      return { id, changed };
    }
    const clash = await getBudgetsForKey(tx, current.trip_id, next.category, next.currency);
    if (clash.length > 0) throw new ValidationError(BUDGET_MESSAGES.duplicate);
    await softDeleteBudget(tx, id, now);
    await enqueue(tx, {
      entity: 'expense_budgets',
      entityId: id,
      op: 'delete',
      patch: {},
      baseVersion: current.version,
      baseSnapshot: {},
      now,
    });
    const newId = await insertBudget(
      tx,
      { tripId: current.trip_id, category: next.category, currency: next.currency },
      next.amountMinor,
      now,
    );
    return { id: newId, changed: true };
  });
  if (result.changed) emitLocalWrite();
  return result.id;
}
