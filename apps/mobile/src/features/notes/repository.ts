import type { SQLiteDatabase } from 'expo-sqlite';

import { SYNC_COLUMNS, upsertSql, valuesOf } from '@/features/data/sql';

import { noteTargetOf, type Note, type NoteTarget, type PinnedNote } from './types';

export const NOTE_COLUMNS = [
  'trip_id',
  'day_id',
  'item_id',
  'stay_id',
  'body',
  'pinned',
  ...SYNC_COLUMNS,
] as const;

const UPSERT_NOTE = upsertSql('notes', NOTE_COLUMNS);

type RawNote = Omit<Note, 'pinned'> & { pinned: number };

function toNote(raw: RawNote): Note {
  return { ...raw, pinned: raw.pinned === 1 };
}

// What a reader may see of a note: the note is live, its item/stay (if any) is live, and a day that
// is gone (removed by a trip-date change, or not yet pulled) turns the note into a trip-level one.
// The server re-targets such notes to the trip itself; doing it on read means nothing is rewritten
// here, so "keep the day" after a conflicted day removal brings the notes back with it.
const VISIBLE = `
  SELECT n.id, n.trip_id,
         CASE WHEN EXISTS (SELECT 1 FROM trip_days d WHERE d.id = n.day_id AND d.deleted_at IS NULL)
              THEN n.day_id END AS day_id,
         n.item_id, n.stay_id, n.body, n.pinned, n.version, n.server_seq,
         n.created_at, n.updated_at, n.deleted_at
    FROM notes n
   WHERE n.deleted_at IS NULL
     AND (n.item_id IS NULL
          OR EXISTS (SELECT 1 FROM itinerary_items i WHERE i.id = n.item_id AND i.deleted_at IS NULL))
     AND (n.stay_id IS NULL
          OR EXISTS (SELECT 1 FROM stays s WHERE s.id = n.stay_id AND s.deleted_at IS NULL))`;

// Newest edit first: the same rule for every list.
const ORDER = 'ORDER BY updated_at DESC, id ASC';

// ---- reads (visible notes only) ---------------------------------------------------------

export async function getNotesForTarget(db: SQLiteDatabase, target: NoteTarget): Promise<Note[]> {
  let rows: RawNote[];
  switch (target.kind) {
    case 'trip':
      rows = await db.getAllAsync<RawNote>(
        `SELECT * FROM (${VISIBLE}) WHERE trip_id = ? AND day_id IS NULL AND item_id IS NULL
           AND stay_id IS NULL ${ORDER}`,
        target.tripId,
      );
      break;
    case 'day':
      rows = await db.getAllAsync<RawNote>(
        `SELECT * FROM (${VISIBLE}) WHERE day_id = ? ${ORDER}`,
        target.dayId,
      );
      break;
    case 'item':
      rows = await db.getAllAsync<RawNote>(
        `SELECT * FROM (${VISIBLE}) WHERE item_id = ? ${ORDER}`,
        target.itemId,
      );
      break;
    case 'stay':
      rows = await db.getAllAsync<RawNote>(
        `SELECT * FROM (${VISIBLE}) WHERE stay_id = ? ${ORDER}`,
        target.stayId,
      );
      break;
    default: {
      const unreachable: never = target;
      return unreachable;
    }
  }
  return rows.map(toNote);
}

/** One visible note, for its editor. Null once it is deleted (here or elsewhere) or its parent is. */
export async function getVisibleNoteById(db: SQLiteDatabase, id: string): Promise<Note | null> {
  const raw = await db.getFirstAsync<RawNote>(`SELECT * FROM (${VISIBLE}) WHERE id = ?`, id);
  return raw === null ? null : toNote(raw);
}

/** Pinned notes of a trip from every level, newest edit first, each with its source label input. */
export async function getPinnedNotesByTripId(
  db: SQLiteDatabase,
  tripId: string,
): Promise<PinnedNote[]> {
  type PinnedRow = RawNote & {
    item_title: string | null;
    stay_name: string | null;
    day_title: string | null;
    day_date: string | null;
  };
  // One query: the source labels come from joins, not one lookup per note.
  const raws = await db.getAllAsync<PinnedRow>(
    `SELECT v.*, i.title AS item_title, s.name AS stay_name, d.title AS day_title, d.date AS day_date
       FROM (${VISIBLE}) v
       LEFT JOIN itinerary_items i ON i.id = v.item_id
       LEFT JOIN stays s ON s.id = v.stay_id
       LEFT JOIN trip_days d ON d.id = v.day_id
      WHERE v.trip_id = ? AND v.pinned = 1
      ORDER BY v.updated_at DESC, v.id ASC`,
    tripId,
  );
  return raws.map((row) => {
    const { item_title, stay_name, day_title, day_date, ...raw } = row;
    const note = toNote(raw);
    const target = noteTargetOf(note);
    switch (target.kind) {
      case 'item':
        return { note, target, title: item_title, date: null };
      case 'stay':
        return { note, target, title: stay_name, date: null };
      case 'day':
        return { note, target, title: day_title, date: day_date };
      case 'trip':
        return { note, target, title: null, date: null };
      default: {
        const unreachable: never = target;
        return unreachable;
      }
    }
  });
}

/** The note exactly as stored (live only), for operations: no read-side re-targeting. */
export async function getLiveNote(db: SQLiteDatabase, id: string): Promise<Note | null> {
  const raw = await db.getFirstAsync<RawNote>(
    'SELECT * FROM notes WHERE id = ? AND deleted_at IS NULL',
    id,
  );
  return raw === null ? null : toNote(raw);
}

// ---- writes (callers own the transaction) -----------------------------------------------

export async function upsertNote(db: SQLiteDatabase, note: Note): Promise<void> {
  await db.runAsync(UPSERT_NOTE, valuesOf({ ...note, pinned: note.pinned ? 1 : 0 }, NOTE_COLUMNS));
}

export async function softDeleteNote(db: SQLiteDatabase, id: string, now: string): Promise<void> {
  await db.runAsync(
    'UPDATE notes SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL',
    now,
    now,
    id,
  );
}
