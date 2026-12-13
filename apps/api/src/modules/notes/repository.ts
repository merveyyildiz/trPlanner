import { and, asc, eq, gt, isNull, sql } from 'drizzle-orm';
import { notes, type NoteRow } from '../../db/schema.js';
import type { Db } from '../../db/types.js';

// Every function takes userId first and filters by it; there is no unscoped read.

type NoteInsert = typeof notes.$inferInsert;
// Targets other than day_id (re-targeting on day removal) are immutable and not updatable here.
type Changes = Partial<
  Omit<
    NoteInsert,
    'id' | 'userId' | 'tripId' | 'itemId' | 'stayId' | 'version' | 'serverSeq' | 'createdAt'
  >
>;

// Includes tombstones: sync needs to see deleted rows to report conflicts.
export async function findNoteById(
  db: Db,
  userId: string,
  id: string,
): Promise<NoteRow | undefined> {
  const [row] = await db
    .select()
    .from(notes)
    .where(and(eq(notes.userId, userId), eq(notes.id, id)))
    .limit(1);
  return row;
}

type TargetColumn = 'tripId' | 'dayId' | 'itemId' | 'stayId';

// One query per target kind; the column set is closed, so there is no dynamic SQL.
export async function findLiveNotesByTarget(
  db: Db,
  userId: string,
  column: TargetColumn,
  targetId: string,
): Promise<NoteRow[]> {
  return db
    .select()
    .from(notes)
    .where(and(eq(notes.userId, userId), eq(notes[column], targetId), isNull(notes.deletedAt)))
    .orderBy(asc(notes.id));
}

export async function insertNote(
  db: Db,
  userId: string,
  values: Omit<NoteInsert, 'userId' | 'version' | 'serverSeq'>,
  serverSeq: number,
): Promise<NoteRow | undefined> {
  const [row] = await db
    .insert(notes)
    .values({ ...values, userId, version: 1, serverSeq })
    .onConflictDoNothing()
    .returning();
  return row;
}

export async function updateNote(
  db: Db,
  userId: string,
  id: string,
  expectedVersion: number,
  changes: Changes,
  serverSeq: number,
): Promise<NoteRow | undefined> {
  const [row] = await db
    .update(notes)
    .set({
      ...changes,
      serverSeq,
      updatedAt: sql`now()`,
      version: sql`${notes.version} + 1`,
    })
    .where(and(eq(notes.id, id), eq(notes.userId, userId), eq(notes.version, expectedVersion)))
    .returning();
  return row;
}

export async function listNoteChangesSince(
  db: Db,
  userId: string,
  cursor: number,
  limit: number,
): Promise<NoteRow[]> {
  return db
    .select()
    .from(notes)
    .where(and(eq(notes.userId, userId), gt(notes.serverSeq, cursor)))
    .orderBy(asc(notes.serverSeq))
    .limit(limit);
}
