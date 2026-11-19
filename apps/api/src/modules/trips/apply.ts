import {
  DestinationCreatePatch,
  DestinationUpdatePatch,
  ErrorCode,
  SYNC_ENTITIES_PUSH_ORDER,
  TripCreatePatch,
  TripDayCreatePatch,
  TripDayUpdatePatch,
  TripUpdatePatch,
  type Mutation,
  type MutationResult,
  type SyncChange,
  type SyncEntity,
} from '@trplanner/shared';
import type { z } from 'zod';
import type { DestinationRow, TripDayRow, TripRow } from '../../db/schema.js';
import type { Db } from '../../db/types.js';
import * as repo from './repository.js';

// Applies one sync mutation to the trip-related tables. The sync service owns the transaction,
// the per-user lock, idempotency and server_seq allocation; this file owns the domain rules.
// Every rejection is raised BEFORE the first write of a mutation so a rejected mutation never
// leaves partial changes in the surrounding transaction.

export type AllocateSeq = () => Promise<number>;

export interface ApplyContext {
  db: Db;
  userId: string;
  allocateSeq: AllocateSeq;
}

type Wire = Record<string, unknown>;

interface SyncRowBase {
  id: string;
  version: number;
  serverSeq: number;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

class MutationRejected extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

function reject(code: string, message: string): never {
  throw new MutationRejected(code, message);
}

const invalid = (message: string): never => reject(ErrorCode.SYNC_MUTATION_INVALID, message);
const notFound = (what: string): never =>
  reject(ErrorCode.SYNC_ENTITY_NOT_FOUND, `${what} not found`);

// ---- wire format (snake_case column names, shared with the device schema) --------------

const iso = (value: Date | null): string | null => (value ? value.toISOString() : null);

function baseWire(row: SyncRowBase): Wire {
  return {
    id: row.id,
    version: row.version,
    server_seq: row.serverSeq,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
    deleted_at: iso(row.deletedAt),
  };
}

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

// ---- generic mutation runner -----------------------------------------------------------

interface EntitySpec<Row extends SyncRowBase, C, U> {
  label: string;
  createSchema: z.ZodType<C>;
  updateSchema: z.ZodType<U>;
  toWire: (row: Row) => Wire;
  find: (ctx: ApplyContext, id: string) => Promise<Row | undefined>;
  create: (ctx: ApplyContext, id: string, patch: C) => Promise<Row | undefined>;
  update: (ctx: ApplyContext, current: Row, patch: U) => Promise<Row | undefined>;
  remove: (ctx: ApplyContext, current: Row) => Promise<Row | undefined>;
}

function parsePatch<T>(schema: z.ZodType<T>, patch: Record<string, unknown>): T {
  const parsed = schema.safeParse(patch);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'patch'}: ${issue.message}`)
      .join('; ');
    return invalid(detail);
  }
  return parsed.data;
}

const applied = (row: SyncRowBase): MutationResult => ({
  status: 'applied',
  version: row.version,
  serverSeq: row.serverSeq,
});

async function runMutation<Row extends SyncRowBase, C, U>(
  spec: EntitySpec<Row, C, U>,
  ctx: ApplyContext,
  mutation: Mutation,
): Promise<MutationResult> {
  const { entityId, baseVersion, patch } = mutation;

  switch (mutation.op) {
    case 'create': {
      const data = parsePatch(spec.createSchema, patch);
      // Same id already stored for this user: a replay that lost its processed_mutations entry.
      const existing = await spec.find(ctx, entityId);
      if (existing) return applied(existing);
      const row = await spec.create(ctx, entityId, data);
      return row ? applied(row) : invalid('id is already in use');
    }
    case 'update': {
      const data = parsePatch(spec.updateSchema, patch);
      if (Object.values(data as Record<string, unknown>).every((v) => v === undefined)) {
        invalid('patch must change at least one field');
      }
      const current = await spec.find(ctx, entityId);
      if (!current) return notFound(spec.label);
      // Editing a tombstone or a stale version is a conflict the client resolves (3-way merge).
      if (current.deletedAt !== null || current.version !== baseVersion) {
        return { status: 'conflict', current: spec.toWire(current) };
      }
      const row = await spec.update(ctx, current, data);
      return row ? applied(row) : notFound(spec.label);
    }
    case 'delete': {
      const current = await spec.find(ctx, entityId);
      if (!current) return notFound(spec.label);
      if (current.deletedAt !== null) return applied(current);
      if (current.version !== baseVersion) {
        return { status: 'conflict', current: spec.toWire(current) };
      }
      const row = await spec.remove(ctx, current);
      return row ? applied(row) : notFound(spec.label);
    }
    default: {
      const never: never = mutation.op;
      return never;
    }
  }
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

  async remove(ctx, current) {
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

// ---- public API ------------------------------------------------------------------------

// ---- applier registry ------------------------------------------------------------------

// One applier per registered sync entity: how to apply a mutation and how to read its changes
// for pull. Typed as Record<SyncEntity, ...> so a new registry entry without an applier fails
// to compile.
export interface EntityApplier {
  readonly entity: SyncEntity;
  apply(ctx: ApplyContext, mutation: Mutation): Promise<MutationResult>;
  listChanges(db: Db, userId: string, cursor: number, limit: number): Promise<SyncChange[]>;
}

function makeApplier<Row extends SyncRowBase, C, U>(
  entity: SyncEntity,
  spec: EntitySpec<Row, C, U>,
  listRows: (db: Db, userId: string, cursor: number, limit: number) => Promise<Row[]>,
): EntityApplier {
  return {
    entity,
    apply: (ctx, mutation) => runMutation(spec, ctx, mutation),
    async listChanges(db, userId, cursor, limit) {
      const rows = await listRows(db, userId, cursor, limit);
      return rows.map((row) => ({ entity, row: spec.toWire(row), serverSeq: row.serverSeq }));
    },
  };
}

export const ENTITY_APPLIERS: Record<SyncEntity, EntityApplier> = {
  trips: makeApplier('trips', tripSpec, repo.listTripChangesSince),
  destinations: makeApplier('destinations', destinationSpec, repo.listDestinationChangesSince),
  trip_days: makeApplier('trip_days', tripDaySpec, repo.listDayChangesSince),
};

// ---- public API ------------------------------------------------------------------------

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
