import { and, asc, eq, gt, isNull, sql } from 'drizzle-orm';
import { stays, type StayRow } from '../../db/schema.js';
import type { Db } from '../../db/types.js';

// Every function takes userId first and filters by it; there is no unscoped read.

type StayInsert = typeof stays.$inferInsert;
type Changes = Partial<
  Omit<StayInsert, 'id' | 'userId' | 'tripId' | 'version' | 'serverSeq' | 'createdAt'>
>;

// Includes tombstones: sync needs to see deleted rows to report conflicts.
export async function findStayById(
  db: Db,
  userId: string,
  id: string,
): Promise<StayRow | undefined> {
  const [row] = await db
    .select()
    .from(stays)
    .where(and(eq(stays.userId, userId), eq(stays.id, id)))
    .limit(1);
  return row;
}

export async function findLiveStaysByTrip(
  db: Db,
  userId: string,
  tripId: string,
): Promise<StayRow[]> {
  return db
    .select()
    .from(stays)
    .where(and(eq(stays.userId, userId), eq(stays.tripId, tripId), isNull(stays.deletedAt)))
    .orderBy(asc(stays.checkInDate), asc(stays.id));
}

export async function insertStay(
  db: Db,
  userId: string,
  values: Omit<StayInsert, 'userId' | 'version' | 'serverSeq'>,
  serverSeq: number,
): Promise<StayRow | undefined> {
  const [row] = await db
    .insert(stays)
    .values({ ...values, userId, version: 1, serverSeq })
    .onConflictDoNothing()
    .returning();
  return row;
}

export async function updateStay(
  db: Db,
  userId: string,
  id: string,
  expectedVersion: number,
  changes: Changes,
  serverSeq: number,
): Promise<StayRow | undefined> {
  const [row] = await db
    .update(stays)
    .set({
      ...changes,
      serverSeq,
      updatedAt: sql`now()`,
      version: sql`${stays.version} + 1`,
    })
    .where(and(eq(stays.id, id), eq(stays.userId, userId), eq(stays.version, expectedVersion)))
    .returning();
  return row;
}

export async function listStayChangesSince(
  db: Db,
  userId: string,
  cursor: number,
  limit: number,
): Promise<StayRow[]> {
  return db
    .select()
    .from(stays)
    .where(and(eq(stays.userId, userId), gt(stays.serverSeq, cursor)))
    .orderBy(asc(stays.serverSeq))
    .limit(limit);
}
