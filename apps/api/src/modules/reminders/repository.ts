import { and, asc, eq, gt, isNull, sql } from 'drizzle-orm';
import { reminders, type ReminderRow } from '../../db/schema.js';
import type { Db } from '../../db/types.js';

// Every function takes userId first and filters by it; there is no unscoped read.

type ReminderInsert = typeof reminders.$inferInsert;
// Target and anchor are immutable.
type Changes = Partial<Pick<ReminderInsert, 'offsetMinutes' | 'enabled' | 'deletedAt'>>;

// Includes tombstones: sync needs to see deleted rows to report conflicts.
export async function findReminderById(
  db: Db,
  userId: string,
  id: string,
): Promise<ReminderRow | undefined> {
  const [row] = await db
    .select()
    .from(reminders)
    .where(and(eq(reminders.userId, userId), eq(reminders.id, id)))
    .limit(1);
  return row;
}

type TargetColumn = 'tripId' | 'itemId' | 'stayId';

// One query per target kind; the column set is closed, so there is no dynamic SQL.
export async function findLiveRemindersByTarget(
  db: Db,
  userId: string,
  column: TargetColumn,
  targetId: string,
): Promise<ReminderRow[]> {
  return db
    .select()
    .from(reminders)
    .where(
      and(
        eq(reminders.userId, userId),
        eq(reminders[column], targetId),
        isNull(reminders.deletedAt),
      ),
    )
    .orderBy(asc(reminders.id));
}

export async function insertReminder(
  db: Db,
  userId: string,
  values: Omit<ReminderInsert, 'userId' | 'version' | 'serverSeq'>,
  serverSeq: number,
): Promise<ReminderRow | undefined> {
  const [row] = await db
    .insert(reminders)
    .values({ ...values, userId, version: 1, serverSeq })
    .onConflictDoNothing()
    .returning();
  return row;
}

export async function updateReminder(
  db: Db,
  userId: string,
  id: string,
  expectedVersion: number,
  changes: Changes,
  serverSeq: number,
): Promise<ReminderRow | undefined> {
  const [row] = await db
    .update(reminders)
    .set({
      ...changes,
      serverSeq,
      updatedAt: sql`now()`,
      version: sql`${reminders.version} + 1`,
    })
    .where(
      and(
        eq(reminders.id, id),
        eq(reminders.userId, userId),
        eq(reminders.version, expectedVersion),
      ),
    )
    .returning();
  return row;
}

export async function listReminderChangesSince(
  db: Db,
  userId: string,
  cursor: number,
  limit: number,
): Promise<ReminderRow[]> {
  return db
    .select()
    .from(reminders)
    .where(and(eq(reminders.userId, userId), gt(reminders.serverSeq, cursor)))
    .orderBy(asc(reminders.serverSeq))
    .limit(limit);
}
