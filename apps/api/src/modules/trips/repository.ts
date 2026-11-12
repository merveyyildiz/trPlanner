import { and, asc, eq, gt, isNull, ne, sql } from 'drizzle-orm';
import {
  destinations,
  tripDays,
  trips,
  type DestinationRow,
  type TripDayRow,
  type TripRow,
} from '../../db/schema.js';
import type { Db } from '../../db/types.js';

// Every function takes userId first and filters by it; there is no unscoped read.

type TripInsert = typeof trips.$inferInsert;
type DestinationInsert = typeof destinations.$inferInsert;
type TripDayInsert = typeof tripDays.$inferInsert;

type Changes<T> = Partial<Omit<T, 'id' | 'userId' | 'version' | 'serverSeq' | 'createdAt'>>;

// Bookkeeping applied to every accepted change: bump version, stamp the per-user cursor.
function bump(serverSeq: number) {
  return { serverSeq, updatedAt: sql`now()` } as const;
}

// ---- trips ---------------------------------------------------------------

export async function findTripsByUser(db: Db, userId: string): Promise<TripRow[]> {
  return db
    .select()
    .from(trips)
    .where(and(eq(trips.userId, userId), isNull(trips.deletedAt)))
    .orderBy(sql`${trips.startDate} ASC NULLS LAST`, asc(trips.createdAt), asc(trips.id));
}

// Includes tombstones: sync needs to see deleted rows to report conflicts.
export async function findTripById(
  db: Db,
  userId: string,
  tripId: string,
): Promise<TripRow | undefined> {
  const [row] = await db
    .select()
    .from(trips)
    .where(and(eq(trips.userId, userId), eq(trips.id, tripId)))
    .limit(1);
  return row;
}

export async function insertTrip(
  db: Db,
  userId: string,
  values: Omit<TripInsert, 'userId' | 'version' | 'serverSeq'>,
  serverSeq: number,
): Promise<TripRow | undefined> {
  const [row] = await db
    .insert(trips)
    .values({ ...values, userId, version: 1, serverSeq })
    .onConflictDoNothing()
    .returning();
  return row;
}

export async function updateTrip(
  db: Db,
  userId: string,
  tripId: string,
  expectedVersion: number,
  changes: Changes<TripInsert>,
  serverSeq: number,
): Promise<TripRow | undefined> {
  const [row] = await db
    .update(trips)
    .set({ ...changes, ...bump(serverSeq), version: sql`${trips.version} + 1` })
    .where(and(eq(trips.id, tripId), eq(trips.userId, userId), eq(trips.version, expectedVersion)))
    .returning();
  return row;
}

export async function listTripChangesSince(
  db: Db,
  userId: string,
  cursor: number,
  limit: number,
): Promise<TripRow[]> {
  return db
    .select()
    .from(trips)
    .where(and(eq(trips.userId, userId), gt(trips.serverSeq, cursor)))
    .orderBy(asc(trips.serverSeq))
    .limit(limit);
}

// ---- destinations --------------------------------------------------------

export async function findDestinationsByTrip(
  db: Db,
  userId: string,
  tripId: string,
): Promise<DestinationRow[]> {
  return db
    .select()
    .from(destinations)
    .where(
      and(
        eq(destinations.userId, userId),
        eq(destinations.tripId, tripId),
        isNull(destinations.deletedAt),
      ),
    )
    .orderBy(asc(destinations.sortKey), asc(destinations.id));
}

export async function findDestinationById(
  db: Db,
  userId: string,
  destinationId: string,
): Promise<DestinationRow | undefined> {
  const [row] = await db
    .select()
    .from(destinations)
    .where(and(eq(destinations.userId, userId), eq(destinations.id, destinationId)))
    .limit(1);
  return row;
}

export async function insertDestination(
  db: Db,
  userId: string,
  values: Omit<DestinationInsert, 'userId' | 'version' | 'serverSeq'>,
  serverSeq: number,
): Promise<DestinationRow | undefined> {
  const [row] = await db
    .insert(destinations)
    .values({ ...values, userId, version: 1, serverSeq })
    .onConflictDoNothing()
    .returning();
  return row;
}

export async function updateDestination(
  db: Db,
  userId: string,
  destinationId: string,
  expectedVersion: number,
  changes: Changes<DestinationInsert>,
  serverSeq: number,
): Promise<DestinationRow | undefined> {
  const [row] = await db
    .update(destinations)
    .set({ ...changes, ...bump(serverSeq), version: sql`${destinations.version} + 1` })
    .where(
      and(
        eq(destinations.id, destinationId),
        eq(destinations.userId, userId),
        eq(destinations.version, expectedVersion),
      ),
    )
    .returning();
  return row;
}

export async function listDestinationChangesSince(
  db: Db,
  userId: string,
  cursor: number,
  limit: number,
): Promise<DestinationRow[]> {
  return db
    .select()
    .from(destinations)
    .where(and(eq(destinations.userId, userId), gt(destinations.serverSeq, cursor)))
    .orderBy(asc(destinations.serverSeq))
    .limit(limit);
}

// ---- trip days -----------------------------------------------------------

export async function findDaysByTrip(
  db: Db,
  userId: string,
  tripId: string,
): Promise<TripDayRow[]> {
  return db
    .select()
    .from(tripDays)
    .where(
      and(eq(tripDays.userId, userId), eq(tripDays.tripId, tripId), isNull(tripDays.deletedAt)),
    )
    .orderBy(asc(tripDays.date), asc(tripDays.id));
}

export async function findDayById(
  db: Db,
  userId: string,
  dayId: string,
): Promise<TripDayRow | undefined> {
  const [row] = await db
    .select()
    .from(tripDays)
    .where(and(eq(tripDays.userId, userId), eq(tripDays.id, dayId)))
    .limit(1);
  return row;
}

// Another live day on the same date would violate the partial unique index.
export async function findLiveDayOnDate(
  db: Db,
  userId: string,
  tripId: string,
  date: string,
  excludeDayId: string,
): Promise<TripDayRow | undefined> {
  const [row] = await db
    .select()
    .from(tripDays)
    .where(
      and(
        eq(tripDays.userId, userId),
        eq(tripDays.tripId, tripId),
        eq(tripDays.date, date),
        isNull(tripDays.deletedAt),
        ne(tripDays.id, excludeDayId),
      ),
    )
    .limit(1);
  return row;
}

export async function insertDay(
  db: Db,
  userId: string,
  values: Omit<TripDayInsert, 'userId' | 'version' | 'serverSeq'>,
  serverSeq: number,
): Promise<TripDayRow | undefined> {
  const [row] = await db
    .insert(tripDays)
    .values({ ...values, userId, version: 1, serverSeq })
    .onConflictDoNothing()
    .returning();
  return row;
}

export async function updateDay(
  db: Db,
  userId: string,
  dayId: string,
  expectedVersion: number,
  changes: Changes<TripDayInsert>,
  serverSeq: number,
): Promise<TripDayRow | undefined> {
  const [row] = await db
    .update(tripDays)
    .set({ ...changes, ...bump(serverSeq), version: sql`${tripDays.version} + 1` })
    .where(
      and(
        eq(tripDays.id, dayId),
        eq(tripDays.userId, userId),
        eq(tripDays.version, expectedVersion),
      ),
    )
    .returning();
  return row;
}

export async function listDayChangesSince(
  db: Db,
  userId: string,
  cursor: number,
  limit: number,
): Promise<TripDayRow[]> {
  return db
    .select()
    .from(tripDays)
    .where(and(eq(tripDays.userId, userId), gt(tripDays.serverSeq, cursor)))
    .orderBy(asc(tripDays.serverSeq))
    .limit(limit);
}
