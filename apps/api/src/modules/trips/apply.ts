import {
  DestinationCreatePatch,
  DestinationUpdatePatch,
  ErrorCode,
  TripCreatePatch,
  TripDayCreatePatch,
  TripDayUpdatePatch,
  TripUpdatePatch,
} from '@trplanner/shared';
import type { DestinationRow, TripDayRow, TripRow } from '../../db/schema.js';
import { moveItemsToIdeas, tombstoneItemsOfTrip } from '../itinerary/apply.js';
import { tombstoneMealDetailsOfTrip } from '../meals/apply.js';
import { moveNotesOfDayToTrip, tombstoneNotesOfTrip } from '../notes/apply.js';
import { tombstoneBudgetsOfTrip, tombstoneExpensesOfTrip } from '../expenses/apply.js';
import { tombstoneRemindersOfTrip } from '../reminders/apply.js';
import { tombstoneStaysOfTrip } from '../stays/apply.js';
import { tombstoneTransportOfTrip } from '../transport/apply.js';
import {
  baseWire,
  invalid,
  makeApplier,
  notFound,
  reject,
  type ApplyContext,
  type EntityApplier,
  type EntitySpec,
  type Wire,
} from '../sync/runner.js';
import * as repo from './repository.js';

// Domain rules for the trip-related sync entities (trips, destinations, trip_days). The generic
// mutation runner lives in modules/sync/runner.ts.

export function tripToWire(row: TripRow): Wire {
  return {
    ...baseWire(row),
    name: row.name,
    start_date: row.startDate,
    end_date: row.endDate,
    primary_timezone: row.primaryTimezone,
    cover_url: row.coverUrl,
  };
}

export function destinationToWire(row: DestinationRow): Wire {
  return {
    ...baseWire(row),
    trip_id: row.tripId,
    name: row.name,
    country_code: row.countryCode,
    timezone: row.timezone,
    lat: row.lat,
    lng: row.lng,
    sort_key: row.sortKey,
  };
}

export function tripDayToWire(row: TripDayRow): Wire {
  return {
    ...baseWire(row),
    trip_id: row.tripId,
    date: row.date,
    timezone: row.timezone,
    title: row.title,
    destination_id: row.destinationId,
  };
}

// ---- shared rules ----------------------------------------------------------------------

function assertDateOrder(start: string | null, end: string | null): void {
  // ISO dates compare correctly as strings.
  if (start !== null && end !== null && end < start) {
    reject(ErrorCode.TRIP_INVALID_DATES, 'end_date must be on or after start_date');
  }
}

async function requireLiveTrip(ctx: ApplyContext, tripId: string): Promise<TripRow> {
  const trip = await repo.findTripById(ctx.db, ctx.userId, tripId);
  if (!trip || trip.deletedAt !== null) return notFound('Trip');
  return trip;
}

async function requireLiveDestinationInTrip(
  ctx: ApplyContext,
  destinationId: string,
  tripId: string,
): Promise<void> {
  const destination = await repo.findDestinationById(ctx.db, ctx.userId, destinationId);
  if (!destination || destination.deletedAt !== null || destination.tripId !== tripId) {
    notFound('Destination');
  }
}

// ---- entity specs ----------------------------------------------------------------------

const tripSpec: EntitySpec<TripRow, TripCreatePatch, TripUpdatePatch> = {
  label: 'Trip',
  createSchema: TripCreatePatch,
  updateSchema: TripUpdatePatch,
  toWire: tripToWire,
  find: (ctx, id) => repo.findTripById(ctx.db, ctx.userId, id),

  async create(ctx, id, patch) {
    assertDateOrder(patch.start_date, patch.end_date);
    const serverSeq = await ctx.allocateSeq();
    return repo.insertTrip(
      ctx.db,
      ctx.userId,
      {
        id,
        name: patch.name,
        startDate: patch.start_date,
        endDate: patch.end_date,
        primaryTimezone: patch.primary_timezone,
        coverUrl: patch.cover_url,
      },
      serverSeq,
    );
  },

  async update(ctx, current, patch) {
    assertDateOrder(
      patch.start_date !== undefined ? patch.start_date : current.startDate,
      patch.end_date !== undefined ? patch.end_date : current.endDate,
    );
    const serverSeq = await ctx.allocateSeq();
    return repo.updateTrip(
      ctx.db,
      ctx.userId,
      current.id,
      current.version,
      {
        name: patch.name,
        startDate: patch.start_date,
        endDate: patch.end_date,
        primaryTimezone: patch.primary_timezone,
        coverUrl: patch.cover_url,
      },
      serverSeq,
    );
  },

  // Soft-delete cascades in the service (not via FK) so every child gets its own version bump
  // and server_seq and therefore syncs as a tombstone.
  async remove(ctx, current) {
    const deletedAt = new Date();
    const tripSeq = await ctx.allocateSeq();
    const row = await repo.updateTrip(
      ctx.db,
      ctx.userId,
      current.id,
      current.version,
      { deletedAt },
      tripSeq,
    );
    for (const destination of await repo.findDestinationsByTrip(ctx.db, ctx.userId, current.id)) {
      await repo.updateDestination(
        ctx.db,
        ctx.userId,
        destination.id,
        destination.version,
        { deletedAt },
        await ctx.allocateSeq(),
      );
    }
    await tombstoneStaysOfTrip(ctx, current.id, deletedAt);
    // Items go before their days so no live item ever points at a tombstoned day; transport
    // details follow their items.
    await tombstoneItemsOfTrip(ctx, current.id, deletedAt);
    await tombstoneTransportOfTrip(ctx, current.id, deletedAt);
    await tombstoneMealDetailsOfTrip(ctx, current.id, deletedAt);
    await tombstoneNotesOfTrip(ctx, current.id, deletedAt);
    await tombstoneRemindersOfTrip(ctx, current.id, deletedAt);
    await tombstoneExpensesOfTrip(ctx, current.id, deletedAt);
    await tombstoneBudgetsOfTrip(ctx, current.id, deletedAt);
    for (const day of await repo.findDaysByTrip(ctx.db, ctx.userId, current.id)) {
      await repo.updateDay(
        ctx.db,
        ctx.userId,
        day.id,
        day.version,
        { deletedAt },
        await ctx.allocateSeq(),
      );
    }
    return row;
  },
};

const destinationSpec: EntitySpec<DestinationRow, DestinationCreatePatch, DestinationUpdatePatch> =
  {
    label: 'Destination',
    createSchema: DestinationCreatePatch,
    updateSchema: DestinationUpdatePatch,
    toWire: destinationToWire,
    find: (ctx, id) => repo.findDestinationById(ctx.db, ctx.userId, id),

    async create(ctx, id, patch) {
      await requireLiveTrip(ctx, patch.trip_id);
      const serverSeq = await ctx.allocateSeq();
      return repo.insertDestination(
        ctx.db,
        ctx.userId,
        {
          id,
          tripId: patch.trip_id,
          name: patch.name,
          countryCode: patch.country_code,
          timezone: patch.timezone,
          lat: patch.lat,
          lng: patch.lng,
          sortKey: patch.sort_key,
        },
        serverSeq,
      );
    },

    async update(ctx, current, patch) {
      const serverSeq = await ctx.allocateSeq();
      return repo.updateDestination(
        ctx.db,
        ctx.userId,
        current.id,
        current.version,
        {
          name: patch.name,
          countryCode: patch.country_code,
          timezone: patch.timezone,
          lat: patch.lat,
          lng: patch.lng,
          sortKey: patch.sort_key,
        },
        serverSeq,
      );
    },

    async remove(ctx, current) {
      const serverSeq = await ctx.allocateSeq();
      return repo.updateDestination(
        ctx.db,
        ctx.userId,
        current.id,
        current.version,
        { deletedAt: new Date() },
        serverSeq,
      );
    },
  };

const tripDaySpec: EntitySpec<TripDayRow, TripDayCreatePatch, TripDayUpdatePatch> = {
  label: 'Day',
  createSchema: TripDayCreatePatch,
  updateSchema: TripDayUpdatePatch,
  toWire: tripDayToWire,
  find: (ctx, id) => repo.findDayById(ctx.db, ctx.userId, id),

  async create(ctx, id, patch) {
    await requireLiveTrip(ctx, patch.trip_id);
    if (patch.destination_id !== null) {
      await requireLiveDestinationInTrip(ctx, patch.destination_id, patch.trip_id);
    }
    const clash = await repo.findLiveDayOnDate(ctx.db, ctx.userId, patch.trip_id, patch.date, id);
    if (clash) invalid('the trip already has a day for this date');
    const serverSeq = await ctx.allocateSeq();
    return repo.insertDay(
      ctx.db,
      ctx.userId,
      {
        id,
        tripId: patch.trip_id,
        date: patch.date,
        timezone: patch.timezone,
        title: patch.title,
        destinationId: patch.destination_id,
      },
      serverSeq,
    );
  },

  async update(ctx, current, patch) {
    if (patch.destination_id) {
      await requireLiveDestinationInTrip(ctx, patch.destination_id, current.tripId);
    }
    const serverSeq = await ctx.allocateSeq();
    return repo.updateDay(
      ctx.db,
      ctx.userId,
      current.id,
      current.version,
      {
        timezone: patch.timezone,
        title: patch.title,
        destinationId: patch.destination_id,
      },
      serverSeq,
    );
  },

  // ADR 0012 rule 3d: items on a removed day are kept as ideas, not deleted; ADR 0017: its notes
  // move to the trip.
  async remove(ctx, current) {
    await moveItemsToIdeas(ctx, current.id);
    await moveNotesOfDayToTrip(ctx, current.id);
    const serverSeq = await ctx.allocateSeq();
    return repo.updateDay(
      ctx.db,
      ctx.userId,
      current.id,
      current.version,
      { deletedAt: new Date() },
      serverSeq,
    );
  },
};

// ---- appliers --------------------------------------------------------------------------

export const tripApplier: EntityApplier = makeApplier('trips', tripSpec, repo.listTripChangesSince);
export const destinationApplier: EntityApplier = makeApplier(
  'destinations',
  destinationSpec,
  repo.listDestinationChangesSince,
);
export const tripDayApplier: EntityApplier = makeApplier(
  'trip_days',
  tripDaySpec,
  repo.listDayChangesSince,
);
