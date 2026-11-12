import { and, count, desc, eq, gt, isNull, lt, sql } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import {
  passwordResets,
  refreshTokens,
  userSyncState,
  users,
  type PasswordResetRow,
  type RefreshTokenRow,
  type UserRow,
} from '../../db/schema.js';
import { uuidv7 } from '../../lib/uuid.js';

type Transaction = Parameters<Parameters<PostgresJsDatabase['transaction']>[0]>[0];
// Repositories accept either the pool or an open transaction so services control atomicity.
export type Db = PostgresJsDatabase | Transaction;

export async function createUser(
  db: Db,
  input: { email: string; passwordHash: string; displayName: string },
): Promise<UserRow> {
  const [row] = await db
    .insert(users)
    .values({
      id: uuidv7(),
      email: input.email,
      passwordHash: input.passwordHash,
      displayName: input.displayName,
    })
    .returning();
  if (!row) throw new Error('createUser: insert returned no row');
  return row;
}

export async function findUserByEmail(db: Db, email: string): Promise<UserRow | undefined> {
  const [row] = await db
    .select()
    .from(users)
    .where(and(eq(users.email, email), isNull(users.deletedAt)))
    .limit(1);
  return row;
}

export async function findUserById(db: Db, userId: string): Promise<UserRow | undefined> {
  const [row] = await db
    .select()
    .from(users)
    .where(and(eq(users.id, userId), isNull(users.deletedAt)))
    .limit(1);
  return row;
}

export async function updateUserPassword(
  db: Db,
  userId: string,
  passwordHash: string,
): Promise<void> {
  await db
    .update(users)
    .set({ passwordHash, version: sql`${users.version} + 1`, updatedAt: sql`now()` })
    .where(and(eq(users.id, userId), isNull(users.deletedAt)));
}

export async function createUserSyncState(db: Db, userId: string): Promise<void> {
  await db.insert(userSyncState).values({ userId }).onConflictDoNothing();
}

export async function createRefreshToken(
  db: Db,
  input: { userId: string; tokenHash: string; familyId: string; expiresAt: Date },
): Promise<void> {
  await db.insert(refreshTokens).values({ id: uuidv7(), ...input });
}

export async function findRefreshTokenByHash(
  db: Db,
  tokenHash: string,
): Promise<RefreshTokenRow | undefined> {
  const [row] = await db
    .select()
    .from(refreshTokens)
    .where(eq(refreshTokens.tokenHash, tokenHash))
    .limit(1);
  return row;
}

// Returns false when the token was already revoked, which makes rotation race-safe:
// of two concurrent refreshes with the same token only one wins the UPDATE.
export async function revokeRefreshToken(
  db: Db,
  userId: string,
  tokenId: string,
): Promise<boolean> {
  const rows = await db
    .update(refreshTokens)
    .set({ revokedAt: sql`now()` })
    .where(
      and(
        eq(refreshTokens.id, tokenId),
        eq(refreshTokens.userId, userId),
        isNull(refreshTokens.revokedAt),
      ),
    )
    .returning({ id: refreshTokens.id });
  return rows.length > 0;
}

export async function revokeTokenFamily(db: Db, userId: string, familyId: string): Promise<void> {
  await db
    .update(refreshTokens)
    .set({ revokedAt: sql`now()` })
    .where(
      and(
        eq(refreshTokens.userId, userId),
        eq(refreshTokens.familyId, familyId),
        isNull(refreshTokens.revokedAt),
      ),
    );
}

export async function revokeAllUserTokenFamilies(db: Db, userId: string): Promise<void> {
  await db
    .update(refreshTokens)
    .set({ revokedAt: sql`now()` })
    .where(and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt)));
}

export async function createPasswordReset(
  db: Db,
  input: { userId: string; codeHash: string; expiresAt: Date },
): Promise<void> {
  await db.insert(passwordResets).values({ id: uuidv7(), ...input });
}

export async function findLatestPasswordReset(
  db: Db,
  userId: string,
): Promise<PasswordResetRow | undefined> {
  const [row] = await db
    .select()
    .from(passwordResets)
    .where(eq(passwordResets.userId, userId))
    .orderBy(desc(passwordResets.createdAt), desc(passwordResets.id))
    .limit(1);
  return row;
}

export async function countRecentPasswordResets(
  db: Db,
  userId: string,
  since: Date,
): Promise<number> {
  const [row] = await db
    .select({ value: count() })
    .from(passwordResets)
    .where(and(eq(passwordResets.userId, userId), gt(passwordResets.createdAt, since)));
  return row?.value ?? 0;
}

// Single-use guarantee: only the first caller flips used_at from NULL.
export async function markPasswordResetUsed(
  db: Db,
  userId: string,
  resetId: string,
): Promise<boolean> {
  const rows = await db
    .update(passwordResets)
    .set({ usedAt: sql`now()` })
    .where(
      and(
        eq(passwordResets.id, resetId),
        eq(passwordResets.userId, userId),
        isNull(passwordResets.usedAt),
      ),
    )
    .returning({ id: passwordResets.id });
  return rows.length > 0;
}

// Atomically burns one attempt. Returns false when the cap is already reached, so concurrent
// guesses cannot exceed maxAttempts.
export async function incrementResetAttempts(
  db: Db,
  userId: string,
  resetId: string,
  maxAttempts: number,
): Promise<boolean> {
  const rows = await db
    .update(passwordResets)
    .set({ attempts: sql`${passwordResets.attempts} + 1` })
    .where(
      and(
        eq(passwordResets.id, resetId),
        eq(passwordResets.userId, userId),
        isNull(passwordResets.usedAt),
        lt(passwordResets.attempts, maxAttempts),
      ),
    )
    .returning({ id: passwordResets.id });
  return rows.length > 0;
}
