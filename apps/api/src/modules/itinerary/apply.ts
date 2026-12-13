import {
  ItineraryItemCreatePatch,
  ItineraryItemUpdatePatch,
  itemCostIssue,
  itemTimingIssue,
} from '@trplanner/shared';
import type { ItineraryItemRow } from '../../db/schema.js';
import { tombstoneMealDetailsOfItem } from '../meals/apply.js';
import { tombstoneNotesOfItem } from '../notes/apply.js';
import { tombstoneExpensesOfItem } from '../expenses/apply.js';
import { tombstoneRemindersOfItem } from '../reminders/apply.js';
import { tombstoneTransportOfItem } from '../transport/apply.js';
import { findDay, findTrip } from '../trips/lookup.js';
import {
  baseWire,
  invalid,
  makeApplier,
  notFound,
  type ApplyContext,
  type EntityApplier,
  type EntitySpec,
  type Wire,
} from '../sync/runner.js';
import * as repo from './repository.js';

// Itinerary item rules (ADR 0012). Items sync as the entity `itinerary_items`.

export function itemToWire(row: ItineraryItemRow): Wire {
  return {
    ...baseWire(row),
    trip_id: row.tripId,
    day_id: row.dayId,
    kind: row.kind,
    title: row.title,
    description: row.description,
    start_local: row.startLocal,
    start_tz: row.startTz,
    end_local: row.endLocal,
    end_tz: row.endTz,
    duration_minutes: row.durationMinutes,
    location_text: row.locationText,
    cost_minor: row.costMinor,
    cost_currency: row.costCurrency,
    booking_ref: row.bookingRef,
    booking_url: row.bookingUrl,
    sort_key: row.sortKey,
  };
}

// Rule 3d: an item that references a day removed in the meantime (for instance after a trip date
// change on another device) is stored as an idea instead of failing the mutation. A day that does
// not exist, belongs to another trip or to another user is "not found" (never leaks existence).
async function resolveDayId(
  ctx: ApplyContext,
  dayId: string | null,
  tripId: string,
): Promise<string | null> {
  if (dayId === null) return null;
  const day = await findDay(ctx.db, ctx.userId, dayId);
  if (!day || day.tripId !== tripId) return notFound('Day');
  return day.deletedAt === null ? day.id : null;
}

const itemSpec: EntitySpec<ItineraryItemRow, ItineraryItemCreatePatch, ItineraryItemUpdatePatch> = {
  label: 'Item',
  createSchema: ItineraryItemCreatePatch,
  updateSchema: ItineraryItemUpdatePatch,
  toWire: itemToWire,
  find: (ctx, id) => repo.findItemById(ctx.db, ctx.userId, id),

  async create(ctx, id, patch) {
    const trip = await findTrip(ctx.db, ctx.userId, patch.trip_id);
    if (!trip || trip.deletedAt !== null) return notFound('Trip');
    const dayId = await resolveDayId(ctx, patch.day_id, patch.trip_id);
    const serverSeq = await ctx.allocateSeq();
    return repo.insertItem(
      ctx.db,
      ctx.userId,
      {
        id,
        tripId: patch.trip_id,
        dayId,
        kind: patch.kind,
        title: patch.title,
        description: patch.description,
        startLocal: patch.start_local,
        startTz: patch.start_tz,
        endLocal: patch.end_local,
        endTz: patch.end_tz,
        durationMinutes: patch.duration_minutes,
        locationText: patch.location_text,
        costMinor: patch.cost_minor,
        costCurrency: patch.cost_currency,
        bookingRef: patch.booking_ref,
        bookingUrl: patch.booking_url,
        sortKey: patch.sort_key,
      },
      serverSeq,
    );
  },

  async update(ctx, current, patch) {
    // The schema checks what the patch alone can prove; the cross-field rules need the stored
    // values for fields the patch leaves out, so they run on the merged row.
    const merged = {
      start_local: patch.start_local !== undefined ? patch.start_local : current.startLocal,
      start_tz: patch.start_tz !== undefined ? patch.start_tz : current.startTz,
      end_local: patch.end_local !== undefined ? patch.end_local : current.endLocal,
      end_tz: patch.end_tz !== undefined ? patch.end_tz : current.endTz,
      cost_minor: patch.cost_minor !== undefined ? patch.cost_minor : current.costMinor,
      cost_currency: patch.cost_currency !== undefined ? patch.cost_currency : current.costCurrency,
    };
    const issue = itemTimingIssue(merged) ?? itemCostIssue(merged);
    if (issue) invalid(issue);

    const dayId =
      patch.day_id === undefined
        ? undefined
        : await resolveDayId(ctx, patch.day_id, current.tripId);
    const serverSeq = await ctx.allocateSeq();
    return repo.updateItem(
      ctx.db,
      ctx.userId,
      current.id,
      current.version,
      {
        dayId,
        kind: patch.kind,
        title: patch.title,
        description: patch.description,
        startLocal: patch.start_local,
        startTz: patch.start_tz,
        endLocal: patch.end_local,
        endTz: patch.end_tz,
        durationMinutes: patch.duration_minutes,
        locationText: patch.location_text,
        costMinor: patch.cost_minor,
        costCurrency: patch.cost_currency,
        bookingRef: patch.booking_ref,
        bookingUrl: patch.booking_url,
        sortKey: patch.sort_key,
      },
      serverSeq,
    );
  },

  // The transport/meal detail (same id) and the item's notes are tombstoned in the same
  // transaction so their deletes sync too.
  async remove(ctx, current) {
    const deletedAt = new Date();
    const serverSeq = await ctx.allocateSeq();
    const row = await repo.updateItem(
      ctx.db,
      ctx.userId,
      current.id,
      current.version,
      { deletedAt },
      serverSeq,
    );
    if (row) {
      await tombstoneTransportOfItem(ctx, current.id, deletedAt);
      await tombstoneMealDetailsOfItem(ctx, current.id, deletedAt);
      await tombstoneNotesOfItem(ctx, current.id, deletedAt);
      await tombstoneRemindersOfItem(ctx, current.id, deletedAt);
      await tombstoneExpensesOfItem(ctx, current.id, deletedAt);
    }
    return row;
  },
};

export const itineraryItemApplier: EntityApplier = makeApplier(
  'itinerary_items',
  itemSpec,
  repo.listItemChangesSince,
);

// ---- cascades called by the trips module ----------------------------------------------

/**
 * Rule 3d: a removed day keeps its items; they become ideas (day_id NULL, times kept). Each item
 * gets its own version bump and server_seq so devices pull the move.
 */
export async function moveItemsToIdeas(ctx: ApplyContext, dayId: string): Promise<void> {
  for (const item of await repo.findLiveItemsByDay(ctx.db, ctx.userId, dayId)) {
    await repo.updateItem(
      ctx.db,
      ctx.userId,
      item.id,
      item.version,
      { dayId: null },
      await ctx.allocateSeq(),
    );
  }
}

/** Trip soft-delete: every live item gets its own tombstone so the delete syncs. */
export async function tombstoneItemsOfTrip(
  ctx: ApplyContext,
  tripId: string,
  deletedAt: Date,
): Promise<void> {
  for (const item of await repo.findLiveItemsByTrip(ctx.db, ctx.userId, tripId)) {
    await repo.updateItem(
      ctx.db,
      ctx.userId,
      item.id,
      item.version,
      { deletedAt },
      await ctx.allocateSeq(),
    );
  }
}
