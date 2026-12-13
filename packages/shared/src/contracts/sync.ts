import { z } from 'zod';
import {
  ExpenseBudgetCreatePatch,
  ExpenseBudgetUpdatePatch,
  ExpenseCreatePatch,
  ExpenseUpdatePatch,
} from './expenses.js';
import { ItineraryItemCreatePatch, ItineraryItemUpdatePatch } from './itinerary-items.js';
import { MealDetailsCreatePatch, MealDetailsUpdatePatch } from './meals.js';
import { NoteCreatePatch, NoteUpdatePatch } from './notes.js';
import { ReminderCreatePatch, ReminderUpdatePatch } from './reminders.js';
import { StayCreatePatch, StayUpdatePatch } from './stays.js';
import { TransportCreatePatch, TransportUpdatePatch } from './transport.js';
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
  /** Entities that must exist first (may be several); drives push ordering, parents before children. */
  readonly parents: readonly string[];
  readonly createSchema: z.ZodType;
  readonly updateSchema: z.ZodType;
}

// Key order is the canonical push/pull order and must keep every parent before its children.
export const SYNC_ENTITY_REGISTRY = {
  trips: {
    entity: 'trips',
    tableName: 'trips',
    parents: [],
    createSchema: TripCreatePatch,
    updateSchema: TripUpdatePatch,
  },
  destinations: {
    entity: 'destinations',
    tableName: 'destinations',
    parents: ['trips'],
    createSchema: DestinationCreatePatch,
    updateSchema: DestinationUpdatePatch,
  },
  stays: {
    entity: 'stays',
    tableName: 'stays',
    parents: ['trips'],
    createSchema: StayCreatePatch,
    updateSchema: StayUpdatePatch,
  },
  trip_days: {
    entity: 'trip_days',
    tableName: 'trip_days',
    parents: ['destinations'],
    createSchema: TripDayCreatePatch,
    updateSchema: TripDayUpdatePatch,
  },
  itinerary_items: {
    entity: 'itinerary_items',
    tableName: 'itinerary_items',
    parents: ['trip_days'],
    createSchema: ItineraryItemCreatePatch,
    updateSchema: ItineraryItemUpdatePatch,
  },
  // 1:1 detail of an itinerary item: its id equals the item's id (ADR 0018).
  transport: {
    entity: 'transport',
    tableName: 'transport',
    parents: ['itinerary_items'],
    createSchema: TransportCreatePatch,
    updateSchema: TransportUpdatePatch,
  },
  meal_details: {
    entity: 'meal_details',
    tableName: 'meal_details',
    parents: ['itinerary_items'],
    createSchema: MealDetailsCreatePatch,
    updateSchema: MealDetailsUpdatePatch,
  },
  // Target FKs are optional; every referenced row must exist first, hence all four parents.
  notes: {
    entity: 'notes',
    tableName: 'notes',
    parents: ['trips', 'trip_days', 'itinerary_items', 'stays'],
    createSchema: NoteCreatePatch,
    updateSchema: NoteUpdatePatch,
  },
  // Exactly one of item/stay is set; the trip is always set (ADR 0021).
  reminders: {
    entity: 'reminders',
    tableName: 'reminders',
    parents: ['trips', 'itinerary_items', 'stays'],
    createSchema: ReminderCreatePatch,
    updateSchema: ReminderUpdatePatch,
  },
  // Optional link to one item or stay (ADR 0023); every referenced row must exist first.
  expenses: {
    entity: 'expenses',
    tableName: 'expenses',
    parents: ['trips', 'itinerary_items', 'stays'],
    createSchema: ExpenseCreatePatch,
    updateSchema: ExpenseUpdatePatch,
  },
  expense_budgets: {
    entity: 'expense_budgets',
    tableName: 'expense_budgets',
    parents: ['trips'],
    createSchema: ExpenseBudgetCreatePatch,
    updateSchema: ExpenseBudgetUpdatePatch,
  },
} as const satisfies Record<string, SyncEntityMeta>;

export type SyncEntity = keyof typeof SYNC_ENTITY_REGISTRY;

const SYNC_ENTITY_NAMES = Object.keys(SYNC_ENTITY_REGISTRY) as [SyncEntity, ...SyncEntity[]];

export const SyncEntity = z.enum(SYNC_ENTITY_NAMES);

export function getSyncEntityMeta(entity: SyncEntity): SyncEntityMeta {
  return SYNC_ENTITY_REGISTRY[entity];
}

/**
 * Entities ordered so every parent precedes its children: trips, destinations, stays, trip_days,
 * itinerary_items, transport, meal_details, notes, reminders, expenses, expense_budgets (depth-first over `parents`, in registry key order).
 */
export const SYNC_ENTITIES_PUSH_ORDER: readonly SyncEntity[] = (() => {
  const ordered: SyncEntity[] = [];
  const visit = (name: SyncEntity): void => {
    if (ordered.includes(name)) return;
    SYNC_ENTITY_REGISTRY[name].parents.forEach((parent) => visit(parent as SyncEntity));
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
