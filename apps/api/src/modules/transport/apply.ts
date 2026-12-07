import { TransportCreatePatch, TransportUpdatePatch } from '@trplanner/shared';
import type { TransportRow } from '../../db/schema.js';
import { findItem } from '../itinerary/lookup.js';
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

// Transport detail rules (ADR 0016, 0018). A transport row is the 1:1 detail of an itinerary item
// of kind `transport`; its id IS the item's id. Departure/arrival times live on the item.

export function transportToWire(row: TransportRow): Wire {
  return {
    ...baseWire(row),
    trip_id: row.tripId,
    mode: row.mode,
    carrier: row.carrier,
    number: row.number,
    from_name: row.fromName,
    to_name: row.toName,
    from_code: row.fromCode,
    to_code: row.toCode,
    terminal: row.terminal,
    gate: row.gate,
    platform: row.platform,
    coach: row.coach,
    seat: row.seat,
    travel_class: row.travelClass,
  };
}

const transportSpec: EntitySpec<TransportRow, TransportCreatePatch, TransportUpdatePatch> = {
  label: 'Transport',
  createSchema: TransportCreatePatch,
  updateSchema: TransportUpdatePatch,
  toWire: transportToWire,
  find: (ctx, id) => repo.findTransportById(ctx.db, ctx.userId, id),

  async create(ctx, id, patch) {
    // Another user's item, an unknown id and an item of another trip are all "not found".
    const item = await findItem(ctx.db, ctx.userId, id);
    if (!item || item.tripId !== patch.trip_id) return notFound('Item');
    if (item.kind !== 'transport') return invalid('the item is not of kind transport');
    const serverSeq = await ctx.allocateSeq();
    return repo.insertTransport(
      ctx.db,
      ctx.userId,
      {
        id,
        tripId: patch.trip_id,
        mode: patch.mode,
        carrier: patch.carrier,
        number: patch.number,
        fromName: patch.from_name,
        toName: patch.to_name,
        fromCode: patch.from_code,
        toCode: patch.to_code,
        terminal: patch.terminal,
        gate: patch.gate,
        platform: patch.platform,
        coach: patch.coach,
        seat: patch.seat,
        travelClass: patch.travel_class,
        // A detail for an already-removed item is stored tombstoned (ADR 0012 rule 3d reasoning):
        // the device sees the delete instead of the mutation failing.
        deletedAt: item.deletedAt,
      },
      serverSeq,
    );
  },

  async update(ctx, current, patch) {
    const serverSeq = await ctx.allocateSeq();
    return repo.updateTransport(
      ctx.db,
      ctx.userId,
      current.id,
      current.version,
      {
        mode: patch.mode,
        carrier: patch.carrier,
        number: patch.number,
        fromName: patch.from_name,
        toName: patch.to_name,
        fromCode: patch.from_code,
        toCode: patch.to_code,
        terminal: patch.terminal,
        gate: patch.gate,
        platform: patch.platform,
        coach: patch.coach,
        seat: patch.seat,
        travelClass: patch.travel_class,
      },
      serverSeq,
    );
  },

  async remove(ctx, current) {
    const serverSeq = await ctx.allocateSeq();
    return repo.updateTransport(
      ctx.db,
      ctx.userId,
      current.id,
      current.version,
      { deletedAt: new Date() },
      serverSeq,
    );
  },
};

export const transportApplier: EntityApplier = makeApplier(
  'transport',
  transportSpec,
  repo.listTransportChangesSince,
);

// ---- cascades called by the itinerary and trips modules ---------------------------------

/** Item soft-delete: the detail gets its own tombstone (version bump + server_seq) so it syncs. */
export async function tombstoneTransportOfItem(
  ctx: ApplyContext,
  itemId: string,
  deletedAt: Date,
): Promise<void> {
  const detail = await repo.findTransportById(ctx.db, ctx.userId, itemId);
  if (!detail || detail.deletedAt !== null) return;
  await repo.updateTransport(
    ctx.db,
    ctx.userId,
    detail.id,
    detail.version,
    { deletedAt },
    await ctx.allocateSeq(),
  );
}

/** Trip soft-delete: every live transport detail of the trip gets its own tombstone. */
export async function tombstoneTransportOfTrip(
  ctx: ApplyContext,
  tripId: string,
  deletedAt: Date,
): Promise<void> {
  for (const detail of await repo.findLiveTransportByTrip(ctx.db, ctx.userId, tripId)) {
    await repo.updateTransport(
      ctx.db,
      ctx.userId,
      detail.id,
      detail.version,
      { deletedAt },
      await ctx.allocateSeq(),
    );
  }
}
