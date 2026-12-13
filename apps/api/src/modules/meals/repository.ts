import { and, asc, eq, gt, isNull, sql } from 'drizzle-orm';
import { mealDetails, type MealDetailsRow } from '../../db/schema.js';
import type { Db } from '../../db/types.js';

// Every function takes userId first and filters by it; there is no unscoped read.

type MealDetailsInsert = typeof mealDetails.$inferInsert;
type Changes = Partial<
  Omit<MealDetailsInsert, 'id' | 'userId' | 'tripId' | 'version' | 'serverSeq' | 'createdAt'>
>;

// Includes tombstones: sync needs to see deleted rows to report conflicts.
export async function findMealDetailsById(
  db: Db,
  userId: string,
  id: string,
): Promise<MealDetailsRow | undefined> {
  const [row] = await db
    .select()
    .from(mealDetails)
    .where(and(eq(mealDetails.userId, userId), eq(mealDetails.id, id)))
    .limit(1);
  return row;
}

export async function findLiveMealDetailsByTrip(
  db: Db,
  userId: string,
  tripId: string,
): Promise<MealDetailsRow[]> {
  return db
    .select()
    .from(mealDetails)
    .where(
      and(
        eq(mealDetails.userId, userId),
        eq(mealDetails.tripId, tripId),
        isNull(mealDetails.deletedAt),
      ),
    )
    .orderBy(asc(mealDetails.id));
}

export async function insertMealDetails(
  db: Db,
  userId: string,
  values: Omit<MealDetailsInsert, 'userId' | 'version' | 'serverSeq'>,
  serverSeq: number,
): Promise<MealDetailsRow | undefined> {
  const [row] = await db
    .insert(mealDetails)
    .values({ ...values, userId, version: 1, serverSeq })
    .onConflictDoNothing()
    .returning();
  return row;
}

export async function updateMealDetails(
  db: Db,
  userId: string,
  id: string,
  expectedVersion: number,
  changes: Changes,
  serverSeq: number,
): Promise<MealDetailsRow | undefined> {
  const [row] = await db
    .update(mealDetails)
    .set({
      ...changes,
      serverSeq,
      updatedAt: sql`now()`,
      version: sql`${mealDetails.version} + 1`,
    })
    .where(
      and(
        eq(mealDetails.id, id),
        eq(mealDetails.userId, userId),
        eq(mealDetails.version, expectedVersion),
      ),
    )
    .returning();
  return row;
}

export async function listMealDetailsChangesSince(
  db: Db,
  userId: string,
  cursor: number,
  limit: number,
): Promise<MealDetailsRow[]> {
  return db
    .select()
    .from(mealDetails)
    .where(and(eq(mealDetails.userId, userId), gt(mealDetails.serverSeq, cursor)))
    .orderBy(asc(mealDetails.serverSeq))
    .limit(limit);
}
