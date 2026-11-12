import { and, eq, sql } from 'drizzle-orm';
import { processedMutations, userSyncState, type ProcessedMutationRow } from '../../db/schema.js';
import type { Db } from '../../db/types.js';
import { uuidv7 } from '../../lib/uuid.js';

// Registration creates this row; ensuring it here keeps sync working for any pre-existing user.
export async function ensureSyncState(db: Db, userId: string): Promise<void> {
  await db.insert(userSyncState).values({ userId }).onConflictDoNothing();
}

// Row lock held until the surrounding transaction ends. It serialises one user's writes so
// their server_seq values commit in order and a pull cursor can never skip a row.
export async function lockSyncState(db: Db, userId: string): Promise<void> {
  await db
    .select({ userId: userSyncState.userId })
    .from(userSyncState)
    .where(eq(userSyncState.userId, userId))
    .for('update');
}

// Only call while holding the lock from lockSyncState.
export async function nextServerSeq(db: Db, userId: string): Promise<number> {
  const [row] = await db
    .update(userSyncState)
    .set({ lastSeq: sql`${userSyncState.lastSeq} + 1`, updatedAt: sql`now()` })
    .where(eq(userSyncState.userId, userId))
    .returning({ lastSeq: userSyncState.lastSeq });
  if (!row) throw new Error('nextServerSeq: user_sync_state row missing');
  return row.lastSeq;
}

export async function findProcessedMutation(
  db: Db,
  userId: string,
  mutationId: string,
): Promise<ProcessedMutationRow | undefined> {
  const [row] = await db
    .select()
    .from(processedMutations)
    .where(
      and(eq(processedMutations.userId, userId), eq(processedMutations.mutationId, mutationId)),
    )
    .limit(1);
  return row;
}

export async function insertProcessedMutation(
  db: Db,
  userId: string,
  input: {
    mutationId: string;
    entity: string;
    entityId: string;
    resultType: 'applied' | 'conflict' | 'rejected';
    resultData: unknown;
  },
): Promise<void> {
  await db.insert(processedMutations).values({ id: uuidv7(), userId, ...input });
}
