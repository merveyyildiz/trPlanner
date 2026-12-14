import type { SQLiteDatabase } from 'expo-sqlite';
import { randomUUID } from 'expo-crypto';
import { ExpenseCreatePatch, ExpenseUpdatePatch, type ExpenseCategory } from '@trplanner/shared';

import { emitLocalWrite } from '@/features/data/data-events';
import { runInTransaction } from '@/features/data/write-queue';
import { getItemById } from '@/features/itinerary/repository';
import { getStayById } from '@/features/stays/repository';
import {
  diffFields,
  enqueue,
  parseOrThrow,
  ValidationError,
} from '@/features/trips/mutation-helpers';

import {
  getLiveExpense,
  getExpensesForTarget,
  softDeleteExpense,
  upsertExpense,
} from './repository';
import { targetColumns, type Expense, type ExpenseTarget } from './types';

export { ValidationError };

export const EXPENSE_MESSAGES = {
  targetNotFound: 'Bağlanacak kayıt bulunamadı.',
  otherTrip: 'Bağlanacak kayıt bu seyahate ait değil.',
  notFound: 'Harcama bulunamadı.',
} as const;

export interface CreateExpenseInput {
  tripId: string;
  category: ExpenseCategory;
  amountMinor: number;
  currency: string;
  spentOn?: string | null;
  title?: string | null;
  note?: string | null;
  link?: ExpenseTarget | null;
}

// Free text: blank means "not set" (the column CHECK rejects an empty string).
function blankToNull(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

/** The linked record must be live and belong to the same trip. */
async function requireTarget(
  tx: SQLiteDatabase,
  tripId: string,
  target: ExpenseTarget,
): Promise<void> {
  const record =
    target.kind === 'item'
      ? await getItemById(tx, target.itemId)
      : await getStayById(tx, target.stayId);
  if (record === null) throw new ValidationError(EXPENSE_MESSAGES.targetNotFound);
  if (record.trip_id !== tripId) throw new ValidationError(EXPENSE_MESSAGES.otherTrip);
}

/** One transaction: expense row + outbox create. The caller is always a user tap. */
export async function createExpense(
  db: SQLiteDatabase,
  input: CreateExpenseInput,
): Promise<string> {
  const id = randomUUID();
  const now = new Date().toISOString();
  await runInTransaction(db, async (tx) => {
    const link = input.link ?? null;
    if (link !== null) await requireTarget(tx, input.tripId, link);
    const patch = parseOrThrow(ExpenseCreatePatch, {
      trip_id: input.tripId,
      ...targetColumns(link),
      category: input.category,
      amount_minor: input.amountMinor,
      currency: input.currency,
      spent_on: input.spentOn ?? null,
      title: blankToNull(input.title),
      note: blankToNull(input.note),
    });
    await upsertExpense(tx, {
      id,
      ...patch,
      version: 0,
      server_seq: 0,
      created_at: now,
      updated_at: now,
      deleted_at: null,
    });
    await enqueue(tx, {
      entity: 'expenses',
      entityId: id,
      op: 'create',
      patch,
      baseVersion: 0,
      baseSnapshot: {},
      now,
    });
  });
  emitLocalWrite();
  return id;
}

export interface UpdateExpenseInput {
  category?: ExpenseCategory;
  /** Amount and currency always change together (paired fields). */
  amount?: { minor: number; currency: string };
  /** `null` unlinks; `undefined` leaves the link alone. */
  link?: ExpenseTarget | null;
  spentOn?: string | null;
  title?: string | null;
  note?: string | null;
}

// Both halves of a pair travel in one patch (the server rejects a half pair).
const PAIRS: readonly (readonly (keyof Expense)[])[] = [
  ['amount_minor', 'currency'],
  ['item_id', 'stay_id'],
];

export async function updateExpense(
  db: SQLiteDatabase,
  id: string,
  input: UpdateExpenseInput,
): Promise<void> {
  const now = new Date().toISOString();
  const changedSomething = await runInTransaction(db, async (tx) => {
    const current = await getLiveExpense(tx, id);
    if (current === null) throw new ValidationError(EXPENSE_MESSAGES.notFound);
    if (input.link !== undefined && input.link !== null) {
      await requireTarget(tx, current.trip_id, input.link);
    }
    const desired: Record<string, unknown> = {};
    if (input.category !== undefined) desired.category = input.category;
    if (input.amount !== undefined) {
      desired.amount_minor = input.amount.minor;
      desired.currency = input.amount.currency;
    }
    if (input.link !== undefined) Object.assign(desired, targetColumns(input.link));
    if (input.spentOn !== undefined) desired.spent_on = input.spentOn;
    if (input.title !== undefined) desired.title = blankToNull(input.title);
    if (input.note !== undefined) desired.note = blankToNull(input.note);
    const patch = parseOrThrow(ExpenseUpdatePatch, desired);
    const { changed, snapshot } = diffFields<Expense>(current, patch);
    if (Object.keys(changed).length === 0) return false;
    for (const pair of PAIRS) {
      if (!pair.some((field) => field in changed)) continue;
      for (const field of pair) {
        changed[field] = patch[field as keyof typeof patch] ?? current[field];
        snapshot[field] = current[field];
      }
    }
    await upsertExpense(tx, { ...current, ...changed, updated_at: now });
    await enqueue(tx, {
      entity: 'expenses',
      entityId: id,
      op: 'update',
      patch: changed,
      baseVersion: current.version,
      baseSnapshot: snapshot,
      now,
    });
    return true;
  });
  if (changedSomething) emitLocalWrite();
}

export async function deleteExpense(db: SQLiteDatabase, id: string): Promise<void> {
  const now = new Date().toISOString();
  const deleted = await runInTransaction(db, async (tx) => {
    const expense = await getLiveExpense(tx, id);
    if (expense === null) return false;
    await softDeleteExpense(tx, id, now);
    await enqueue(tx, {
      entity: 'expenses',
      entityId: id,
      op: 'delete',
      patch: {},
      baseVersion: expense.version,
      baseSnapshot: {},
      now,
    });
    return true;
  });
  if (deleted) emitLocalWrite();
}

/**
 * "Keep the expenses and delete": unlinks every visible expense of the target (queued updates that
 * set both link columns to null) so a following item/stay delete in the SAME transaction does not
 * take them along. An expense without a title takes the record's title, so a kept "Uçuş TK1035"
 * stays readable once the link is gone. Updates are queued before the delete, so they reach the server first. The caller
 * owns the transaction.
 */
export async function unlinkExpensesOfTarget(
  tx: SQLiteDatabase,
  target: ExpenseTarget,
  recordTitle: string,
  now: string,
): Promise<void> {
  for (const expense of await getExpensesForTarget(tx, target)) {
    const title = expense.title ?? blankToNull(recordTitle);
    const titleChanged = title !== expense.title;
    await upsertExpense(tx, { ...expense, item_id: null, stay_id: null, title, updated_at: now });
    await enqueue(tx, {
      entity: 'expenses',
      entityId: expense.id,
      op: 'update',
      patch: titleChanged
        ? { item_id: null, stay_id: null, title }
        : { item_id: null, stay_id: null },
      baseVersion: expense.version,
      baseSnapshot: titleChanged
        ? { item_id: expense.item_id, stay_id: expense.stay_id, title: expense.title }
        : { item_id: expense.item_id, stay_id: expense.stay_id },
      now,
    });
  }
}
