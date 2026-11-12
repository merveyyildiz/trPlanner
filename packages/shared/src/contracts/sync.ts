import { z } from 'zod';

export const MutationOp = z.enum(['create', 'update', 'delete']);
export type MutationOp = z.infer<typeof MutationOp>;

export const SyncEntity = z.enum(['trips', 'destinations', 'trip_days']);
export type SyncEntity = z.infer<typeof SyncEntity>;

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
