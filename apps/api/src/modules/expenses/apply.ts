import {
  ExpenseBudgetCreatePatch,
  ExpenseBudgetUpdatePatch,
  ExpenseCreatePatch,
  ExpenseUpdatePatch,
} from '@trplanner/shared';
import type { ExpenseBudgetRow, ExpenseRow } from '../../db/schema.js';
import { findItem } from '../itinerary/lookup.js';
import { findStay } from '../stays/lookup.js';
import { findTrip } from '../trips/lookup.js';
import {
  baseWire,
  makeApplier,
  notFound,
  type ApplyContext,
  type EntityApplier,
  type EntitySpec,
  type Wire,
} from '../sync/runner.js';
import * as repo from './repository.js';

// Expense rules (ADR 0023). Money is integer minor units + currency; amounts of different
// currencies are never combined on the server either (there is no aggregation here at all). Shape
// rules (amount range, currency format, at most one link, lengths) are validated by the shared Zod
// schema and backed by DB CHECKs, so a bad push is a rejected mutation and never a database error.
// Budgets have NO uniqueness rule: two offline devices may each create the same budget.

export function expenseToWire(row: ExpenseRow): Wire {
  return {
    ...baseWire(row),
    trip_id: row.tripId,
    item_id: row.itemId,
    stay_id: row.stayId,
    category: row.category,
    amount_minor: row.amountMinor,
    currency: row.currency,
    spent_on: row.spentOn,
    title: row.title,
    note: row.note,
  };
}

export function expenseBudgetToWire(row: ExpenseBudgetRow): Wire {
  return {
    ...baseWire(row),
    trip_id: row.tripId,
    category: row.category,
    currency: row.currency,
    amount_minor: row.amountMinor,
  };
}

interface ResolvedLink {
  itemId: string | null;
  stayId: string | null;
}

// The link target must belong to the same user and the same trip, else "not found" (never reveals
// that the row exists). A target that is already deleted is not an error: the expense is a typed
// money record, so it is stored live with the link dropped (like notes, ADR 0017 amendment).
async function resolveLink(
  ctx: ApplyContext,
  tripId: string,
  itemId: string | null,
  stayId: string | null,
): Promise<ResolvedLink> {
  const none: ResolvedLink = { itemId: null, stayId: null };
  if (itemId !== null) {
    const item = await findItem(ctx.db, ctx.userId, itemId);
    if (!item || item.tripId !== tripId) return notFound('Item');
    return item.deletedAt === null ? { ...none, itemId: item.id } : none;
  }
  if (stayId !== null) {
    const stay = await findStay(ctx.db, ctx.userId, stayId);
    if (!stay || stay.tripId !== tripId) return notFound('Stay');
    return stay.deletedAt === null ? { ...none, stayId: stay.id } : none;
  }
  return none;
}

const expenseSpec: EntitySpec<ExpenseRow, ExpenseCreatePatch, ExpenseUpdatePatch> = {
  label: 'Expense',
  createSchema: ExpenseCreatePatch,
  updateSchema: ExpenseUpdatePatch,
  toWire: expenseToWire,
  find: (ctx, id) => repo.findExpenseById(ctx.db, ctx.userId, id),

  async create(ctx, id, patch) {
    const trip = await findTrip(ctx.db, ctx.userId, patch.trip_id);
    if (!trip || trip.deletedAt !== null) return notFound('Trip');
    const link = await resolveLink(ctx, patch.trip_id, patch.item_id, patch.stay_id);
    const serverSeq = await ctx.allocateSeq();
    return repo.insertExpense(
      ctx.db,
      ctx.userId,
      {
        id,
        tripId: patch.trip_id,
        itemId: link.itemId,
        stayId: link.stayId,
        category: patch.category,
        amountMinor: patch.amount_minor,
        currency: patch.currency,
        spentOn: patch.spent_on,
        title: patch.title,
        note: patch.note,
        deletedAt: null,
      },
      serverSeq,
    );
  },

  async update(ctx, current, patch) {
    // item_id and stay_id are sent together (shared schema); the same target check as on create.
    const link =
      patch.item_id !== undefined && patch.stay_id !== undefined
        ? await resolveLink(ctx, current.tripId, patch.item_id, patch.stay_id)
        : undefined;
    const serverSeq = await ctx.allocateSeq();
    return repo.updateExpense(
      ctx.db,
      ctx.userId,
      current.id,
      current.version,
      {
        category: patch.category,
        amountMinor: patch.amount_minor,
        currency: patch.currency,
        itemId: link?.itemId,
        stayId: link?.stayId,
        spentOn: patch.spent_on,
        title: patch.title,
        note: patch.note,
      },
      serverSeq,
    );
  },

  async remove(ctx, current) {
    const serverSeq = await ctx.allocateSeq();
    return repo.updateExpense(
      ctx.db,
      ctx.userId,
      current.id,
      current.version,
      { deletedAt: new Date() },
      serverSeq,
    );
  },
};

export const expenseApplier: EntityApplier = makeApplier(
  'expenses',
  expenseSpec,
  repo.listExpenseChangesSince,
);

const budgetSpec: EntitySpec<ExpenseBudgetRow, ExpenseBudgetCreatePatch, ExpenseBudgetUpdatePatch> =
  {
    label: 'Expense budget',
    createSchema: ExpenseBudgetCreatePatch,
    updateSchema: ExpenseBudgetUpdatePatch,
    toWire: expenseBudgetToWire,
    find: (ctx, id) => repo.findBudgetById(ctx.db, ctx.userId, id),

    async create(ctx, id, patch) {
      const trip = await findTrip(ctx.db, ctx.userId, patch.trip_id);
      if (!trip || trip.deletedAt !== null) return notFound('Trip');
      const serverSeq = await ctx.allocateSeq();
      return repo.insertBudget(
        ctx.db,
        ctx.userId,
        {
          id,
          tripId: patch.trip_id,
          category: patch.category,
          currency: patch.currency,
          amountMinor: patch.amount_minor,
          deletedAt: null,
        },
        serverSeq,
      );
    },

    async update(ctx, current, patch) {
      const serverSeq = await ctx.allocateSeq();
      return repo.updateBudget(
        ctx.db,
        ctx.userId,
        current.id,
        current.version,
        { amountMinor: patch.amount_minor },
        serverSeq,
      );
    },

    async remove(ctx, current) {
      const serverSeq = await ctx.allocateSeq();
      return repo.updateBudget(
        ctx.db,
        ctx.userId,
        current.id,
        current.version,
        { deletedAt: new Date() },
        serverSeq,
      );
    },
  };

export const expenseBudgetApplier: EntityApplier = makeApplier(
  'expense_budgets',
  budgetSpec,
  repo.listBudgetChangesSince,
);

// ---- cascades called by the trips, itinerary and stays modules --------------------------

async function tombstoneExpenses(
  ctx: ApplyContext,
  column: 'tripId' | 'itemId' | 'stayId',
  targetId: string,
  deletedAt: Date,
): Promise<void> {
  for (const expense of await repo.findLiveExpensesByTarget(ctx.db, ctx.userId, column, targetId)) {
    await repo.updateExpense(
      ctx.db,
      ctx.userId,
      expense.id,
      expense.version,
      { deletedAt },
      await ctx.allocateSeq(),
    );
  }
}

/** Trip soft-delete: every live expense of the trip gets its own tombstone. */
export function tombstoneExpensesOfTrip(
  ctx: ApplyContext,
  tripId: string,
  deletedAt: Date,
): Promise<void> {
  return tombstoneExpenses(ctx, 'tripId', tripId, deletedAt);
}

/** Item soft-delete: the item's linked expenses are tombstoned in the same transaction. */
export function tombstoneExpensesOfItem(
  ctx: ApplyContext,
  itemId: string,
  deletedAt: Date,
): Promise<void> {
  return tombstoneExpenses(ctx, 'itemId', itemId, deletedAt);
}

/** Stay soft-delete: the stay's linked expenses are tombstoned in the same transaction. */
export function tombstoneExpensesOfStay(
  ctx: ApplyContext,
  stayId: string,
  deletedAt: Date,
): Promise<void> {
  return tombstoneExpenses(ctx, 'stayId', stayId, deletedAt);
}

/** Trip soft-delete: every live category budget of the trip gets its own tombstone. */
export async function tombstoneBudgetsOfTrip(
  ctx: ApplyContext,
  tripId: string,
  deletedAt: Date,
): Promise<void> {
  for (const budget of await repo.findLiveBudgetsByTrip(ctx.db, ctx.userId, tripId)) {
    await repo.updateBudget(
      ctx.db,
      ctx.userId,
      budget.id,
      budget.version,
      { deletedAt },
      await ctx.allocateSeq(),
    );
  }
}
