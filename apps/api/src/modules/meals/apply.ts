import { MealDetailsCreatePatch, MealDetailsUpdatePatch } from '@trplanner/shared';
import type { MealDetailsRow } from '../../db/schema.js';
import { findItem } from '../itinerary/lookup.js';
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

// Meal detail rules (ADR 0018). A meal_details row is the 1:1 detail of an itinerary item of kind
// `meal`; its id IS the item's id. Time, cost, booking ref and location live on the item.

export function mealDetailsToWire(row: MealDetailsRow): Wire {
  return {
    ...baseWire(row),
    trip_id: row.tripId,
    meal_type: row.mealType,
    party_size: row.partySize,
    website: row.website,
  };
}

const mealSpec: EntitySpec<MealDetailsRow, MealDetailsCreatePatch, MealDetailsUpdatePatch> = {
  label: 'Meal details',
  createSchema: MealDetailsCreatePatch,
  updateSchema: MealDetailsUpdatePatch,
  toWire: mealDetailsToWire,
  find: (ctx, id) => repo.findMealDetailsById(ctx.db, ctx.userId, id),

  async create(ctx, id, patch) {
    // Another user's item, an unknown id and an item of another trip are all "not found".
    const item = await findItem(ctx.db, ctx.userId, id);
    if (!item || item.tripId !== patch.trip_id) return notFound('Item');
    // No kind check: offline, an item can be created as a meal and re-kinded before the first push,
    // while its queued detail create still arrives. Rejecting it would silently lose the meal
    // fields; readers ignore a detail whose item is not a meal.
    const serverSeq = await ctx.allocateSeq();
    return repo.insertMealDetails(
      ctx.db,
      ctx.userId,
      {
        id,
        tripId: patch.trip_id,
        mealType: patch.meal_type,
        partySize: patch.party_size,
        website: patch.website,
        // A detail for an already-removed item is stored tombstoned (ADR 0012 rule 3d reasoning).
        deletedAt: item.deletedAt,
      },
      serverSeq,
    );
  },

  async update(ctx, current, patch) {
    const serverSeq = await ctx.allocateSeq();
    return repo.updateMealDetails(
      ctx.db,
      ctx.userId,
      current.id,
      current.version,
      { mealType: patch.meal_type, partySize: patch.party_size, website: patch.website },
      serverSeq,
    );
  },

  async remove(ctx, current) {
    const serverSeq = await ctx.allocateSeq();
    return repo.updateMealDetails(
      ctx.db,
      ctx.userId,
      current.id,
      current.version,
      { deletedAt: new Date() },
      serverSeq,
    );
  },
};

export const mealDetailsApplier: EntityApplier = makeApplier(
  'meal_details',
  mealSpec,
  repo.listMealDetailsChangesSince,
);

// ---- cascades called by the itinerary and trips modules ---------------------------------
// A kind change away from `meal` does NOT cascade on the server (same as transport): the device
// keeps the detail so switching back restores it, and readers ignore it while the item is not a
// meal. For the same reason a create is accepted whatever the item's current kind.

/** Item soft-delete: the detail gets its own tombstone (version bump + server_seq) so it syncs. */
export async function tombstoneMealDetailsOfItem(
  ctx: ApplyContext,
  itemId: string,
  deletedAt: Date,
): Promise<void> {
  const detail = await repo.findMealDetailsById(ctx.db, ctx.userId, itemId);
  if (!detail || detail.deletedAt !== null) return;
  await repo.updateMealDetails(
    ctx.db,
    ctx.userId,
    detail.id,
    detail.version,
    { deletedAt },
    await ctx.allocateSeq(),
  );
}

/** Trip soft-delete: every live meal detail of the trip gets its own tombstone. */
export async function tombstoneMealDetailsOfTrip(
  ctx: ApplyContext,
  tripId: string,
  deletedAt: Date,
): Promise<void> {
  for (const detail of await repo.findLiveMealDetailsByTrip(ctx.db, ctx.userId, tripId)) {
    await repo.updateMealDetails(
      ctx.db,
      ctx.userId,
      detail.id,
      detail.version,
      { deletedAt },
      await ctx.allocateSeq(),
    );
  }
}
