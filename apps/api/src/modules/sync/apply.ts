import {
  SYNC_ENTITIES_PUSH_ORDER,
  type Mutation,
  type MutationResult,
  type SyncChange,
  type SyncEntity,
} from '@trplanner/shared';
import type { Db } from '../../db/types.js';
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
};

export async function applyMutation(
  ctx: ApplyContext,
  mutation: Mutation,
): Promise<MutationResult> {
  try {
    return await ENTITY_APPLIERS[mutation.entity].apply(ctx, mutation);
  } catch (error) {
    if (error instanceof MutationRejected) {
      return { status: 'rejected', code: error.code, message: error.message };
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
