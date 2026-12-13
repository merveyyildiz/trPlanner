import {
  MutationResult,
  type Mutation,
  type SyncPullResponse,
  type SyncPushResponse,
} from '@trplanner/shared';
import { getDb } from '../../db/client.js';
import type { Db } from '../../db/types.js';
import { applyMutation, listChangesSince, type SyncLogger } from './apply.js';
import * as repo from './repository.js';

// One transaction per mutation: a bad mutation cannot block the rest of the batch, and anything
// already committed is replay-safe through processed_mutations if the response is lost.
async function processOne(
  db: Db,
  userId: string,
  mutation: Mutation,
  log: SyncLogger,
): Promise<MutationResult> {
  await repo.ensureSyncState(db, userId);
  // Lock first so two concurrent pushes of the same mutation serialise and the second one
  // sees the stored result instead of applying twice.
  await repo.lockSyncState(db, userId);

  const stored = await repo.findProcessedMutation(db, userId, mutation.mutationId);
  if (stored) {
    const replay = MutationResult.safeParse(stored.resultData);
    if (replay.success) return replay.data;
    // A stored result we cannot parse means the ledger is corrupt; fail loudly, never re-apply.
    throw new Error('processed_mutations contains an unreadable result');
  }

  const result = await applyMutation(
    { db, userId, allocateSeq: () => repo.nextServerSeq(db, userId) },
    mutation,
    log,
  );

  await repo.insertProcessedMutation(db, userId, {
    mutationId: mutation.mutationId,
    entity: mutation.entity,
    entityId: mutation.entityId,
    resultType: result.status,
    resultData: result,
  });
  return result;
}

export async function processPush(
  userId: string,
  mutations: readonly Mutation[],
  log: SyncLogger,
): Promise<SyncPushResponse> {
  const db = getDb();
  const results: MutationResult[] = [];
  // Sequential on purpose: later mutations may depend on earlier ones (parent before child).
  for (const mutation of mutations) {
    results.push(await db.transaction((tx) => processOne(tx, userId, mutation, log)));
  }
  return { results };
}

export async function processPull(
  userId: string,
  cursor: number,
  limit: number,
): Promise<SyncPullResponse> {
  // REPEATABLE READ gives all table reads one snapshot. Without it a push committing between
  // the per-table queries could expose seq 5 while hiding seq 4, and the client would skip 4.
  const changes = await getDb().transaction(
    (tx) => listChangesSince(tx, userId, cursor, limit + 1),
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  );
  const hasMore = changes.length > limit;
  const page = hasMore ? changes.slice(0, limit) : changes;
  const last = page.at(-1);
  return { changes: page, nextCursor: last ? last.serverSeq : cursor, hasMore };
}
