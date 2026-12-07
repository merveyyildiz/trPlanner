import { and, asc, eq, gt, isNull, sql } from 'drizzle-orm';
import { transport, type TransportRow } from '../../db/schema.js';
import type { Db } from '../../db/types.js';

// Every function takes userId first and filters by it; there is no unscoped read.

type TransportInsert = typeof transport.$inferInsert;
type Changes = Partial<
  Omit<TransportInsert, 'id' | 'userId' | 'tripId' | 'version' | 'serverSeq' | 'createdAt'>
>;

// Includes tombstones: sync needs to see deleted rows to report conflicts.
export async function findTransportById(
  db: Db,
  userId: string,
  id: string,
): Promise<TransportRow | undefined> {
  const [row] = await db
    .select()
    .from(transport)
    .where(and(eq(transport.userId, userId), eq(transport.id, id)))
    .limit(1);
  return row;
}

export async function findLiveTransportByTrip(
  db: Db,
  userId: string,
  tripId: string,
): Promise<TransportRow[]> {
  return db
    .select()
    .from(transport)
    .where(
      and(eq(transport.userId, userId), eq(transport.tripId, tripId), isNull(transport.deletedAt)),
    )
    .orderBy(asc(transport.id));
}

export async function insertTransport(
  db: Db,
  userId: string,
  values: Omit<TransportInsert, 'userId' | 'version' | 'serverSeq'>,
  serverSeq: number,
): Promise<TransportRow | undefined> {
  const [row] = await db
    .insert(transport)
    .values({ ...values, userId, version: 1, serverSeq })
    .onConflictDoNothing()
    .returning();
  return row;
}

export async function updateTransport(
  db: Db,
  userId: string,
  id: string,
  expectedVersion: number,
  changes: Changes,
  serverSeq: number,
): Promise<TransportRow | undefined> {
  const [row] = await db
    .update(transport)
    .set({
      ...changes,
      serverSeq,
      updatedAt: sql`now()`,
      version: sql`${transport.version} + 1`,
    })
    .where(
      and(
        eq(transport.id, id),
        eq(transport.userId, userId),
        eq(transport.version, expectedVersion),
      ),
    )
    .returning();
  return row;
}

export async function listTransportChangesSince(
  db: Db,
  userId: string,
  cursor: number,
  limit: number,
): Promise<TransportRow[]> {
  return db
    .select()
    .from(transport)
    .where(and(eq(transport.userId, userId), gt(transport.serverSeq, cursor)))
    .orderBy(asc(transport.serverSeq))
    .limit(limit);
}
