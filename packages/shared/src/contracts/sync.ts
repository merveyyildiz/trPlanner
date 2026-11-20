import { z } from 'zod';
import { ItineraryItemCreatePatch, ItineraryItemUpdatePatch } from './itinerary-items.js';
import {
  DestinationCreatePatch,
  DestinationUpdatePatch,
  TripCreatePatch,
  TripDayCreatePatch,
  TripDayUpdatePatch,
  TripUpdatePatch,
} from './trips.js';

export const MutationOp = z.enum(['create', 'update', 'delete']);
export type MutationOp = z.infer<typeof MutationOp>;

// ---- entity registry -------------------------------------------------------------------
// Single list of syncable entities. Adding an entity here (plus an applier on the API and a
// mapping on the device) is what makes it sync; SyncEntity is derived from the keys.

export interface SyncEntityMeta {
  /** Wire name; equals the registry key and the PostgreSQL table name. */
  readonly entity: string;
  readonly tableName: string;
  /** Entity that must exist first; drives push ordering (parents before children). */
  readonly parent: string | null;
  readonly createSchema: z.ZodType;
  readonly updateSchema: z.ZodType;
}

export const SYNC_ENTITY_REGISTRY = {
  trips: {
    entity: 'trips',
    tableName: 'trips',
    parent: null,
    createSchema: TripCreatePatch,
    updateSchema: TripUpdatePatch,
  },
  destinations: {
    entity: 'destinations',
    tableName: 'destinations',
    parent: 'trips',
    createSchema: DestinationCreatePatch,
    updateSchema: DestinationUpdatePatch,
  },
  trip_days: {
    entity: 'trip_days',
    tableName: 'trip_days',
    parent: 'destinations',
    createSchema: TripDayCreatePatch,
    updateSchema: TripDayUpdatePatch,
  },
  itinerary_items: {
    entity: 'itinerary_items',
    tableName: 'itinerary_items',
    parent: 'trip_days',
    createSchema: ItineraryItemCreatePatch,
    updateSchema: ItineraryItemUpdatePatch,
  },
} as const satisfies Record<string, SyncEntityMeta>;

export type SyncEntity = keyof typeof SYNC_ENTITY_REGISTRY;

const SYNC_ENTITY_NAMES = Object.keys(SYNC_ENTITY_REGISTRY) as [SyncEntity, ...SyncEntity[]];

export const SyncEntity = z.enum(SYNC_ENTITY_NAMES);

export function getSyncEntityMeta(entity: SyncEntity): SyncEntityMeta {
  return SYNC_ENTITY_REGISTRY[entity];
}

/** Entities ordered so every parent precedes its children (trips, destinations, trip_days, itinerary_items). */
export const SYNC_ENTITIES_PUSH_ORDER: readonly SyncEntity[] = (() => {
  const ordered: SyncEntity[] = [];
  const visit = (name: SyncEntity): void => {
    if (ordered.includes(name)) return;
    const parent = SYNC_ENTITY_REGISTRY[name].parent;
    if (parent !== null) visit(parent as SyncEntity);
    ordered.push(name);
  };
  SYNC_ENTITY_NAMES.forEach(visit);
  return ordered;
})();

const JsonObject = z.record(z.string(), z.unknown());

export const Mutation = z.object({
  mutationId: z.uuid(),
  entity: SyncEntity,
  entityId: z.uuid(),
  op: MutationOp,
  patch: JsonObject,
  baseVersion: z.number().int().min(0),
  baseSnapshot: JsonObject,
});
export type Mutation = z.infer<typeof Mutation>;

export const SyncPushRequest = z.object({ mutations: z.array(Mutation).min(1).max(100) });
export type SyncPushRequest = z.infer<typeof SyncPushRequest>;

export const MutationResultApplied = z.object({
  status: z.literal('applied'),
  version: z.number().int(),
  serverSeq: z.number().int(),
});
export const MutationResultConflict = z.object({
  status: z.literal('conflict'),
  current: JsonObject,
});
export const MutationResultRejected = z.object({
  status: z.literal('rejected'),
  code: z.string(),
  message: z.string(),
});
export const MutationResult = z.discriminatedUnion('status', [
  MutationResultApplied,
  MutationResultConflict,
  MutationResultRejected,
]);
export type MutationResult = z.infer<typeof MutationResult>;

export const SyncPushResponse = z.object({ results: z.array(MutationResult) });
export type SyncPushResponse = z.infer<typeof SyncPushResponse>;

export const SyncPullQuery = z.object({
  cursor: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(500).default(500),
});
export type SyncPullQuery = z.infer<typeof SyncPullQuery>;

export const SyncChange = z.object({
  entity: SyncEntity,
  row: JsonObject,
  serverSeq: z.number().int(),
});
export type SyncChange = z.infer<typeof SyncChange>;

export const SyncPullResponse = z.object({
  changes: z.array(SyncChange),
  nextCursor: z.number().int(),
  hasMore: z.boolean(),
});
export type SyncPullResponse = z.infer<typeof SyncPullResponse>;
