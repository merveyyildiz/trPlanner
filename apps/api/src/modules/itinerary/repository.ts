import { and, asc, eq, gt, isNull, sql } from 'drizzle-orm';
import { itineraryItems, type ItineraryItemRow } from '../../db/schema.js';
import type { Db } from '../../db/types.js';

// Every function takes userId first and filters by it; there is no unscoped read.

type ItemInsert = typeof itineraryItems.$inferInsert;
type Changes = Partial<Omit<ItemInsert, 'id' | 'userId' | 'version' | 'serverSeq' | 'createdAt'>>;

// Includes tombstones: sync needs to see deleted rows to report conflicts.
export async function findItemById(
  db: Db,
  userId: string,
  itemId: string,
): Promise<ItineraryItemRow | undefined> {
  const [row] = await db
    .select()
    .from(itineraryItems)
    .where(and(eq(itineraryItems.userId, userId), eq(itineraryItems.id, itemId)))
    .limit(1);
  return row;
}

export async function findLiveItemsByDay(
  db: Db,
  userId: string,
  dayId: string,
): Promise<ItineraryItemRow[]> {
  return db
    .select()
    .from(itineraryItems)
    .where(
      and(
        eq(itineraryItems.userId, userId),
        eq(itineraryItems.dayId, dayId),
        isNull(itineraryItems.deletedAt),
      ),
    )
    .orderBy(asc(itineraryItems.sortKey), asc(itineraryItems.id));
}

export async function findLiveItemsByTrip(
  db: Db,
  userId: string,
  tripId: string,
): Promise<ItineraryItemRow[]> {
  return db
    .select()
    .from(itineraryItems)
    .where(
      and(
        eq(itineraryItems.userId, userId),
        eq(itineraryItems.tripId, tripId),
        isNull(itineraryItems.deletedAt),
      ),
    )
    .orderBy(asc(itineraryItems.sortKey), asc(itineraryItems.id));
}

export async function insertItem(
  db: Db,
  userId: string,
  values: Omit<ItemInsert, 'userId' | 'version' | 'serverSeq'>,
  serverSeq: number,
): Promise<ItineraryItemRow | undefined> {
  const [row] = await db
    .insert(itineraryItems)
    .values({ ...values, userId, version: 1, serverSeq })
    .onConflictDoNothing()
    .returning();
  return row;
}

export async function updateItem(
  db: Db,
  userId: string,
  itemId: string,
  expectedVersion: number,
  changes: Changes,
  serverSeq: number,
): Promise<ItineraryItemRow | undefined> {
  const [row] = await db
    .update(itineraryItems)
    .set({
      ...changes,
      serverSeq,
      updatedAt: sql`now()`,
      version: sql`${itineraryItems.version} + 1`,
    })
    .where(
      and(
        eq(itineraryItems.id, itemId),
        eq(itineraryItems.userId, userId),
        eq(itineraryItems.version, expectedVersion),
      ),
    )
    .returning();
  return row;
}

export async function listItemChangesSince(
  db: Db,
  userId: string,
  cursor: number,
  limit: number,
): Promise<ItineraryItemRow[]> {
  return db
    .select()
    .from(itineraryItems)
    .where(and(eq(itineraryItems.userId, userId), gt(itineraryItems.serverSeq, cursor)))
    .orderBy(asc(itineraryItems.serverSeq))
    .limit(limit);
}
