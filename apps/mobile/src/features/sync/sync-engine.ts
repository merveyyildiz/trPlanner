import type { SQLiteDatabase } from 'expo-sqlite';
import {
  SyncEntity,
  SyncPullResponse,
  SyncPushResponse,
  type Mutation,
  type MutationOp,
} from '@trplanner/shared';

import type { ApiError, apiClient as ApiClientInstance } from '@/api/client';
import { emitDataChanged } from '@/features/data/data-events';
import { runInTransaction } from '@/features/data/write-queue';
import {
  getOutboxEntries,
  rebaseOutboxForEntity,
  removeFromOutbox,
  updateOutboxError,
} from '@/features/trips/outbox-repository';
import {
  applyPullChangesWithin,
  setServerVersion,
  upsertWireRow,
} from '@/features/trips/trip-repository';
import { getCursor, setCursor, setLastSyncAt } from '@/features/trips/sync-meta-repository';
import { CONFLICT_MARKER, type OutboxEntry } from '@/features/trips/trip-types';

type ApiClient = typeof ApiClientInstance;

export const PUSH_BATCH_SIZE = 50;
const PULL_PAGE_SIZE = 500;
// Upper bounds so a misbehaving server can never keep the loop spinning forever.
const MAX_PUSH_ROUNDS = 200;
const MAX_PULL_PAGES = 1000;

export interface RejectedMutation {
  entity: string;
  entityId: string;
  code: string;
}

export interface PushResult {
  applied: number;
  conflicts: number;
  rejected: RejectedMutation[];
  // Eligible entries still waiting after this batch.
  hasMore: boolean;
  error: ApiError | null;
}

export interface PullResult {
  pulled: number;
  error: ApiError | null;
}

export interface SyncResult {
  applied: number;
  conflicts: number;
  rejected: RejectedMutation[];
  pulled: number;
  error: ApiError | null;
}

const unexpectedResponse = (): ApiError => ({
  code: 'UNKNOWN',
  message: 'Unexpected response from the server.',
  status: 200,
});

function parseJsonObject(text: string): Record<string, unknown> {
  const value: unknown = JSON.parse(text);
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Outbox JSON must be an object');
  }
  return value as Record<string, unknown>;
}

function entityKey(entry: Pick<OutboxEntry, 'entity' | 'entity_id'>): string {
  return `${entry.entity}:${entry.entity_id}`;
}

/**
 * Which queued entries may go in the next request. At most one per entity: a follow-up edit is
 * based on the version the earlier one produces, so it must wait for that result. Entities with a
 * conflicted entry are held back entirely until the conflict is resolved.
 */
export function selectPushBatch(entries: readonly OutboxEntry[], limit: number): OutboxEntry[] {
  const blocked = new Set(
    entries.filter((e) => e.last_error === CONFLICT_MARKER).map((e) => entityKey(e)),
  );
  const seen = new Set<string>();
  const batch: OutboxEntry[] = [];
  for (const entry of entries) {
    // Skip entries whose entity is not yet supported by the sync protocol.
    if (!SyncEntity.safeParse(entry.entity).success) continue;
    const key = entityKey(entry);
    if (blocked.has(key) || seen.has(key)) {
      continue;
    }
    seen.add(key);
    batch.push(entry);
    if (batch.length === limit) {
      break;
    }
  }
  return batch;
}

export function toMutation(entry: OutboxEntry): Mutation {
  const entity = SyncEntity.parse(entry.entity);
  const op: MutationOp = entry.op;
  return {
    mutationId: entry.mutation_id,
    entity,
    entityId: entry.entity_id,
    op,
    patch: parseJsonObject(entry.patch),
    baseVersion: entry.base_version,
    baseSnapshot: parseJsonObject(entry.base_snapshot),
  };
}

export async function pushOutbox(db: SQLiteDatabase, client: ApiClient): Promise<PushResult> {
  const empty: PushResult = { applied: 0, conflicts: 0, rejected: [], hasMore: false, error: null };
  const entries = await getOutboxEntries(db);
  const batch = selectPushBatch(entries, PUSH_BATCH_SIZE);
  if (batch.length === 0) {
    return empty;
  }

  const response = await client.postAuth<unknown>('/sync/push', {
    mutations: batch.map(toMutation),
  });
  if ('error' in response) {
    // A dropped connection says nothing about the entries; only server-side failures are recorded.
    if (response.error.status !== 0) {
      await Promise.all(
        batch.map((entry) =>
          updateOutboxError(db, entry.id, response.error.code, entry.retry_count + 1),
        ),
      );
    }
    return { ...empty, hasMore: true, error: response.error };
  }

  const parsed = SyncPushResponse.safeParse(response.data);
  if (!parsed.success || parsed.data.results.length !== batch.length) {
    return { ...empty, hasMore: true, error: unexpectedResponse() };
  }
  const { results } = parsed.data;

  let applied = 0;
  let conflicts = 0;
  const rejected: RejectedMutation[] = [];

  // One transaction for the whole response: the row versions and the outbox removal commit
  // together. If the app dies first, the replay is answered from the server's idempotency ledger.
  await runInTransaction(db, async (tx) => {
    for (const [index, entry] of batch.entries()) {
      const result = results[index];
      if (result === undefined) {
        continue;
      }
      const entity = SyncEntity.parse(entry.entity);
      switch (result.status) {
        case 'applied':
          await setServerVersion(tx, entity, entry.entity_id, result.version, result.serverSeq);
          await rebaseOutboxForEntity(tx, entry.entity, entry.entity_id, entry.id, result.version);
          await removeFromOutbox(tx, entry.id);
          applied += 1;
          break;
        case 'conflict':
          // Keep the user's mutation queued and show the server's copy; resolving is Phase 4.
          await upsertWireRow(tx, entity, result.current);
          await updateOutboxError(tx, entry.id, CONFLICT_MARKER, entry.retry_count);
          conflicts += 1;
          break;
        case 'rejected':
          await removeFromOutbox(tx, entry.id);
          rejected.push({ entity: entry.entity, entityId: entry.entity_id, code: result.code });
          break;
        default: {
          const unreachable: never = result;
          return unreachable;
        }
      }
    }
  });
  emitDataChanged();

  const remaining = selectPushBatch(await getOutboxEntries(db), 1);
  return { applied, conflicts, rejected, hasMore: remaining.length > 0, error: null };
}

export async function pullChanges(db: SQLiteDatabase, client: ApiClient): Promise<PullResult> {
  let pulled = 0;
  for (let page = 0; page < MAX_PULL_PAGES; page += 1) {
    const cursor = await getCursor(db);
    const response = await client.getAuth<unknown>(
      `/sync/pull?cursor=${cursor}&limit=${PULL_PAGE_SIZE}`,
    );
    if ('error' in response) {
      return { pulled, error: response.error };
    }
    const parsed = SyncPullResponse.safeParse(response.data);
    if (!parsed.success) {
      return { pulled, error: unexpectedResponse() };
    }
    const { changes, nextCursor, hasMore } = parsed.data;

    // The cursor moves in the same transaction as the rows, so a crash can only repeat a page.
    await runInTransaction(db, async (tx) => {
      await applyPullChangesWithin(tx, changes);
      if (nextCursor > cursor) {
        await setCursor(tx, nextCursor);
      }
    });
    pulled += changes.length;
    if (changes.length > 0) {
      emitDataChanged();
    }
    if (!hasMore || nextCursor <= cursor) {
      break;
    }
  }
  return { pulled, error: null };
}

export async function runSync(db: SQLiteDatabase, client: ApiClient): Promise<SyncResult> {
  const total: SyncResult = { applied: 0, conflicts: 0, rejected: [], pulled: 0, error: null };

  // Push first so our edits reach the server before we read its state back.
  for (let round = 0; round < MAX_PUSH_ROUNDS; round += 1) {
    const push = await pushOutbox(db, client);
    total.applied += push.applied;
    total.conflicts += push.conflicts;
    total.rejected.push(...push.rejected);
    if (push.error !== null) {
      return { ...total, error: push.error };
    }
    const progressed = push.applied + push.conflicts + push.rejected.length > 0;
    if (!push.hasMore || !progressed) {
      break;
    }
  }

  const pull = await pullChanges(db, client);
  total.pulled = pull.pulled;
  if (pull.error !== null) {
    return { ...total, error: pull.error };
  }
  await setLastSyncAt(db, new Date().toISOString());
  return total;
}
