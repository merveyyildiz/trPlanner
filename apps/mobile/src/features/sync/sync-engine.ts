import type { SQLiteDatabase } from 'expo-sqlite';
import { randomUUID } from 'expo-crypto';
import {
  SyncEntity,
  SyncPullResponse,
  SyncPushResponse,
  threeWayMerge,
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
  rewriteOutboxEntry,
  updateOutboxError,
} from '@/features/trips/outbox-repository';
import { restoreTripChildren } from '@/features/trips/trip-cascade';
import {
  applyPullChangesWithin,
  setServerVersion,
  upsertWireRow,
} from '@/features/trips/trip-repository';
import { getCursor, setCursor, setLastSyncAt } from '@/features/trips/sync-meta-repository';
import { CONFLICT_MARKER, type ConflictType, type OutboxEntry } from '@/features/trips/trip-types';

import { insertConflict } from './conflict-repository';
import { withPairedFields } from './paired-fields';

type ApiClient = typeof ApiClientInstance;

export const PUSH_BATCH_SIZE = 50;
// Stops a server that keeps answering `conflict` from spinning the rebase loop forever.
export const MAX_REBASE_ATTEMPTS = 3;
// Ordering keys are presentation: the server value wins without asking (offline-sync skill).
// deleted_at is judged by threeWayMerge's isDeleteConflict; two deletes with different timestamps
// are not a field conflict.
const AUTO_RESOLVE_FIELDS = ['sort_key', 'deleted_at'];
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
  // Conflicts the 3-way merge settled without the user; they are queued again for the next round.
  rebased: number;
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

type ConflictOutcome = 'rebased' | 'conflict' | 'unresolved';

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/**
 * Settles a server `conflict` with a field-level 3-way merge (base = outbox snapshot, mine = the
 * queued patch, theirs = the server row). Runs inside the caller's transaction.
 * - nothing contested: the entry is re-based onto the server version and pushed again;
 * - contested fields or delete-vs-edit: both sides go to the `conflicts` table and the local row
 *   shows the server copy. Uncontested edits from the same patch stay queued so none is lost.
 * `unresolved` means the caller should fall back to parking the entry with CONFLICT_MARKER.
 */
async function settleConflict(
  tx: SQLiteDatabase,
  entity: SyncEntity,
  entry: OutboxEntry,
  theirs: Record<string, unknown>,
  rebaseAttempts: Map<string, number>,
): Promise<ConflictOutcome> {
  if (entry.op === 'create') {
    return 'unresolved';
  }
  const theirsVersion = theirs.version;
  if (typeof theirsVersion !== 'number') {
    return 'unresolved';
  }
  let base: Record<string, unknown>;
  let patch: Record<string, unknown>;
  try {
    base = parseJsonObject(entry.base_snapshot);
    patch = parseJsonObject(entry.patch);
  } catch {
    return 'unresolved';
  }

  const localDeleted = entry.op === 'delete';
  const mine: Record<string, unknown> = localDeleted
    ? { deleted_at: entry.created_at }
    : { ...base, ...patch };
  const merge = threeWayMerge(base, mine, theirs, AUTO_RESOLVE_FIELDS);
  const { merged, isDeleteConflict } = merge;
  // A contested half-pair contests the whole pair, so both halves are asked about together.
  const contestedFields = withPairedFields(entry.entity, merge.contestedFields, Object.keys(patch));
  const now = new Date().toISOString();

  // Fields of my patch the server never touched (or equals already) merge cleanly. Only those
  // that still differ from the server need pushing.
  const keptPatch: Record<string, unknown> = {};
  const keptSnapshot: Record<string, unknown> = {};
  if (!localDeleted && !isDeleteConflict) {
    for (const field of Object.keys(patch)) {
      if (contestedFields.includes(field)) continue;
      if (sameValue(merged[field], patch[field]) && !sameValue(theirs[field], patch[field])) {
        keptPatch[field] = patch[field];
        keptSnapshot[field] = theirs[field] ?? null;
      }
    }
    // Pairs go out whole (the server rejects half a pair), even if one half equals the server.
    for (const field of withPairedFields(
      entry.entity,
      Object.keys(keptPatch),
      Object.keys(patch),
    )) {
      if (!contestedFields.includes(field) && !(field in keptPatch)) {
        keptPatch[field] = patch[field];
        keptSnapshot[field] = theirs[field] ?? null;
      }
    }
  }

  const finishEntry = async (): Promise<void> => {
    if (Object.keys(keptPatch).length === 0) {
      await rebaseOutboxForEntity(tx, entry.entity, entry.entity_id, entry.id, theirsVersion);
      await removeFromOutbox(tx, entry.id);
      return;
    }
    await rewriteOutboxEntry(tx, entry.id, {
      mutationId: randomUUID(),
      patch: keptPatch,
      baseVersion: theirsVersion,
      baseSnapshot: keptSnapshot,
    });
  };

  if (isDeleteConflict || contestedFields.length > 0) {
    const type: ConflictType = isDeleteConflict
      ? localDeleted
        ? 'edit_vs_delete'
        : 'delete_vs_edit'
      : 'field';
    if (type === 'field') {
      for (const field of contestedFields) {
        await insertConflict(tx, {
          id: randomUUID(),
          entity: entry.entity,
          entity_id: entry.entity_id,
          conflict_type: 'field',
          field_name: field,
          my_value: JSON.stringify(mine[field] ?? null),
          their_value: JSON.stringify(theirs[field] ?? null),
          base_value: JSON.stringify(base[field] ?? null),
          created_at: now,
        });
      }
    } else {
      await insertConflict(tx, {
        id: randomUUID(),
        entity: entry.entity,
        entity_id: entry.entity_id,
        conflict_type: type,
        field_name: null,
        // The user's side is kept whole so "restore with my edits" can replay it later.
        my_value: JSON.stringify(mine),
        their_value: JSON.stringify({ deleted_at: theirs.deleted_at ?? null }),
        base_value: JSON.stringify(base),
        created_at: now,
      });
    }
    // The local row shows the server copy; contested fields come back only if the user picks them.
    await upsertWireRow(tx, entity, { ...theirs, ...keptPatch });
    if (type === 'edit_vs_delete' && entry.entity === 'trips') {
      // The trip is live again, so its children (hidden only locally by my delete, stamped with the
      // delete's created_at) must be too: an empty-looking trip invites edits that duplicate days.
      await restoreTripChildren(tx, entry.entity_id, entry.created_at);
    }
    if (isDeleteConflict) {
      await rebaseOutboxForEntity(tx, entry.entity, entry.entity_id, entry.id, theirsVersion);
      await removeFromOutbox(tx, entry.id);
    } else {
      await finishEntry();
    }
    return 'conflict';
  }

  const key = entityKey(entry);
  const attempts = rebaseAttempts.get(key) ?? 0;
  if (attempts >= MAX_REBASE_ATTEMPTS) {
    return 'unresolved';
  }
  rebaseAttempts.set(key, attempts + 1);
  await upsertWireRow(tx, entity, { ...theirs, ...keptPatch });
  if (localDeleted) {
    // Both sides deleted the record: re-sending the delete lets the server acknowledge it.
    await rewriteOutboxEntry(tx, entry.id, {
      mutationId: randomUUID(),
      patch: {},
      baseVersion: theirsVersion,
      baseSnapshot: {},
    });
    return 'rebased';
  }
  await finishEntry();
  return 'rebased';
}

export async function pushOutbox(
  db: SQLiteDatabase,
  client: ApiClient,
  rebaseAttempts: Map<string, number> = new Map(),
): Promise<PushResult> {
  const empty: PushResult = {
    applied: 0,
    conflicts: 0,
    rebased: 0,
    rejected: [],
    hasMore: false,
    error: null,
  };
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
  let rebased = 0;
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
        case 'conflict': {
          const outcome = await settleConflict(tx, entity, entry, result.current, rebaseAttempts);
          if (outcome === 'rebased') {
            rebased += 1;
          } else {
            if (outcome === 'unresolved') {
              // Unexpected shape or rebase budget spent: park the mutation, never drop it.
              await upsertWireRow(tx, entity, result.current);
              await updateOutboxError(tx, entry.id, CONFLICT_MARKER, entry.retry_count);
            }
            conflicts += 1;
          }
          break;
        }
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
  return { applied, conflicts, rebased, rejected, hasMore: remaining.length > 0, error: null };
}

export async function pullChanges(db: SQLiteDatabase, client: ApiClient): Promise<PullResult> {
  const startCursor = await getCursor(db);
  let cursor = startCursor;
  const collected: SyncPullResponse['changes'] = [];
  let complete = false;

  // Fetch every page before touching SQLite: foreign keys are only deferred inside one
  // transaction, and a child can sit on an earlier page than its parent (the parent was edited
  // later, so it has a higher server_seq). Nothing is held open across the network calls, and a
  // failed fetch leaves rows and cursor untouched, so a retry starts clean.
  for (let page = 0; page < MAX_PULL_PAGES; page += 1) {
    const response = await client.getAuth<unknown>(
      `/sync/pull?cursor=${cursor}&limit=${PULL_PAGE_SIZE}`,
    );
    if ('error' in response) {
      return { pulled: 0, error: response.error };
    }
    const parsed = SyncPullResponse.safeParse(response.data);
    if (!parsed.success) {
      return { pulled: 0, error: unexpectedResponse() };
    }
    const { changes, nextCursor, hasMore } = parsed.data;
    collected.push(...changes);
    const advanced = nextCursor > cursor;
    if (advanced) {
      cursor = nextCursor;
    }
    if (!hasMore || !advanced) {
      complete = true;
      break;
    }
  }
  if (!complete) {
    // Applying a partial set could split a child from its parent again; try again next run.
    return { pulled: 0, error: unexpectedResponse() };
  }

  // Rows and the final cursor commit together, so a crash can only repeat the whole pull.
  await runInTransaction(db, async (tx) => {
    await applyPullChangesWithin(tx, collected);
    if (cursor > startCursor) {
      await setCursor(tx, cursor);
    }
  });
  if (collected.length > 0) {
    emitDataChanged();
  }
  return { pulled: collected.length, error: null };
}

export async function runSync(db: SQLiteDatabase, client: ApiClient): Promise<SyncResult> {
  const total: SyncResult = { applied: 0, conflicts: 0, rejected: [], pulled: 0, error: null };

  // Shared across rounds so the rebase cap is per entity per run, not per request.
  const rebaseAttempts = new Map<string, number>();
  // Push first so our edits reach the server before we read its state back.
  for (let round = 0; round < MAX_PUSH_ROUNDS; round += 1) {
    const push = await pushOutbox(db, client, rebaseAttempts);
    total.applied += push.applied;
    total.conflicts += push.conflicts;
    total.rejected.push(...push.rejected);
    if (push.error !== null) {
      return { ...total, error: push.error };
    }
    const progressed = push.applied + push.conflicts + push.rebased + push.rejected.length > 0;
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
