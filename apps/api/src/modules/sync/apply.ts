import type { FastifyBaseLogger } from 'fastify';
import {
  ErrorCode,
  SYNC_ENTITIES_PUSH_ORDER,
  type Mutation,
  type MutationResult,
  type SyncChange,
  type SyncEntity,
} from '@trplanner/shared';
import type { Db } from '../../db/types.js';
import { expenseApplier, expenseBudgetApplier } from '../expenses/apply.js';
import { itineraryItemApplier } from '../itinerary/apply.js';
import { mealDetailsApplier } from '../meals/apply.js';
import { noteApplier } from '../notes/apply.js';
import { reminderApplier } from '../reminders/apply.js';
import { stayApplier } from '../stays/apply.js';
import { transportApplier } from '../transport/apply.js';
import { destinationApplier, tripApplier, tripDayApplier } from '../trips/apply.js';
import { MutationRejected, type ApplyContext, type EntityApplier } from './runner.js';

// Typed as Record<SyncEntity, ...> so a new registry entry without an applier fails to compile.
export const ENTITY_APPLIERS: Record<SyncEntity, EntityApplier> = {
  trips: tripApplier,
  destinations: destinationApplier,
  stays: stayApplier,
  trip_days: tripDayApplier,
  itinerary_items: itineraryItemApplier,
  transport: transportApplier,
  meal_details: mealDetailsApplier,
  notes: noteApplier,
  reminders: reminderApplier,
  expenses: expenseApplier,
  expense_budgets: expenseBudgetApplier,
};

export type SyncLogger = Pick<FastifyBaseLogger, 'warn'>;

const CHECK_VIOLATION = '23514';

interface PgErrorInfo {
  code: string;
  constraint?: string;
}

// Drizzle wraps driver errors (DrizzleQueryError.cause), so walk the cause chain.
function findCheckViolation(error: unknown): PgErrorInfo | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && typeof current === 'object' && current !== null; depth += 1) {
    const candidate = current as { code?: unknown; constraint_name?: unknown; cause?: unknown };
    if (candidate.code === CHECK_VIOLATION) {
      return {
        code: CHECK_VIOLATION,
        constraint:
          typeof candidate.constraint_name === 'string' ? candidate.constraint_name : undefined,
      };
    }
    current = candidate.cause;
  }
  return undefined;
}

// Each mutation runs in its own SAVEPOINT (a nested Drizzle transaction). A failing statement
// aborts a Postgres transaction; the savepoint lets us roll back just this mutation (including
// its server_seq allocation, so no gap) and keep the outer transaction usable for the
// processed_mutations insert and for the rest of the batch.
export async function applyMutation(
  ctx: ApplyContext,
  mutation: Mutation,
  log: SyncLogger,
): Promise<MutationResult> {
  try {
    return await ctx.db.transaction((sp) =>
      ENTITY_APPLIERS[mutation.entity].apply({ ...ctx, db: sp }, mutation),
    );
  } catch (error) {
    if (error instanceof MutationRejected) {
      return { status: 'rejected', code: error.code, message: error.message };
    }
    const violation = findCheckViolation(error);
    if (violation) {
      // A CHECK that Zod did not catch is a missed mirror; log the constraint (never the body).
      log.warn(
        { constraint: violation.constraint, entity: mutation.entity, op: mutation.op },
        'sync mutation violated a database CHECK constraint',
      );
      return {
        status: 'rejected',
        code: ErrorCode.SYNC_MUTATION_INVALID,
        message: 'violates a data rule',
      };
    }
    throw error;
  }
}

// Returns up to `limit` rows across all registered entities with server_seq > cursor, ordered by
// server_seq. Per-user seqs come from one counter, so they are unique across tables.
export async function listChangesSince(
  db: Db,
  userId: string,
  cursor: number,
  limit: number,
): Promise<SyncChange[]> {
  const perEntity = await Promise.all(
    SYNC_ENTITIES_PUSH_ORDER.map((entity) =>
      ENTITY_APPLIERS[entity].listChanges(db, userId, cursor, limit),
    ),
  );
  return perEntity
    .flat()
    .sort((a, b) => a.serverSeq - b.serverSeq)
    .slice(0, limit);
}
