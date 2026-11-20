import type { SQLiteDatabase } from 'expo-sqlite';
import { randomUUID } from 'expo-crypto';
import type { MutationOp, SyncEntity } from '@trplanner/shared';
import type { z } from 'zod';

import { coalesceOutboxEntry } from './outbox-repository';

// Helpers shared by every local operation module (trips, itinerary): validation errors, input
// parsing, the outbox enqueue and the patch/snapshot diff.

export class ValidationError extends Error {}

export function parseOrThrow<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new ValidationError(
      issue === undefined ? 'Invalid input' : `${issue.path.join('.')}: ${issue.message}`,
    );
  }
  return parsed.data;
}

export interface QueuedMutation {
  entity: SyncEntity;
  entityId: string;
  op: MutationOp;
  patch: Record<string, unknown>;
  baseVersion: number;
  baseSnapshot: Record<string, unknown>;
  now: string;
}

/** Queues a mutation inside the caller's transaction, folding it into a pending entry if possible. */
export function enqueue(tx: SQLiteDatabase, mutation: QueuedMutation): Promise<void> {
  return coalesceOutboxEntry(tx, {
    id: randomUUID(),
    mutation_id: randomUUID(),
    entity: mutation.entity,
    entity_id: mutation.entityId,
    op: mutation.op,
    patch: JSON.stringify(mutation.patch),
    base_version: mutation.baseVersion,
    base_snapshot: JSON.stringify(mutation.baseSnapshot),
    created_at: mutation.now,
  });
}

// Only fields that really change go into the patch, and the snapshot records their old values
// (the "base" side of a later 3-way merge).
export function diffFields<Row extends object>(
  current: Row,
  patch: Partial<Record<keyof Row, unknown>>,
): { changed: Record<string, unknown>; snapshot: Record<string, unknown> } {
  const changed: Record<string, unknown> = {};
  const snapshot: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) {
      continue;
    }
    const before = (current as Record<string, unknown>)[key];
    if (before !== value) {
      changed[key] = value;
      snapshot[key] = before;
    }
  }
  return { changed, snapshot };
}
