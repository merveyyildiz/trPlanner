import {
  ErrorCode,
  type Mutation,
  type MutationResult,
  type SyncChange,
  type SyncEntity,
} from '@trplanner/shared';
import type { z } from 'zod';
import type { Db } from '../../db/types.js';

// Generic mutation runner shared by every syncable entity. The sync service owns the transaction,
// the per-user lock, idempotency and server_seq allocation; each entity module owns its domain
// rules and plugs in through an EntitySpec. Every rejection is raised BEFORE the first write of a
// mutation so a rejected mutation never leaves partial changes in the surrounding transaction.

export type AllocateSeq = () => Promise<number>;

export interface ApplyContext {
  db: Db;
  userId: string;
  allocateSeq: AllocateSeq;
}

export type Wire = Record<string, unknown>;

export interface SyncRowBase {
  id: string;
  version: number;
  serverSeq: number;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export class MutationRejected extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function reject(code: string, message: string): never {
  throw new MutationRejected(code, message);
}

export const invalid = (message: string): never => reject(ErrorCode.SYNC_MUTATION_INVALID, message);
export const notFound = (what: string): never =>
  reject(ErrorCode.SYNC_ENTITY_NOT_FOUND, `${what} not found`);

// ---- wire format (snake_case column names, shared with the device schema) --------------

export const iso = (value: Date | null): string | null => (value ? value.toISOString() : null);

export function baseWire(row: SyncRowBase): Wire {
  return {
    id: row.id,
    version: row.version,
    server_seq: row.serverSeq,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
    deleted_at: iso(row.deletedAt),
  };
}

// ---- generic mutation runner -----------------------------------------------------------

export interface EntitySpec<Row extends SyncRowBase, C, U> {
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

// ---- applier --------------------------------------------------------------------------

// One applier per registered sync entity: how to apply a mutation and how to read its changes
// for pull.
export interface EntityApplier {
  readonly entity: SyncEntity;
  apply(ctx: ApplyContext, mutation: Mutation): Promise<MutationResult>;
  listChanges(db: Db, userId: string, cursor: number, limit: number): Promise<SyncChange[]>;
}

export function makeApplier<Row extends SyncRowBase, C, U>(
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
