import { z } from 'zod';
import { NoteWire } from '@trplanner/shared';

// SQLite has no boolean: `pinned` is stored as 0/1. The row schema accepts both forms, so the same
// schema validates pull pages (boolean) and raw SQLite reads (0/1); the type is the wire row.
export const NoteRowSchema = NoteWire.extend({
  pinned: z.preprocess((value) => (value === 0 || value === 1 ? value === 1 : value), z.boolean()),
});
export type Note = NoteWire;

/** What a note is attached to. `trip` = a trip-level note (no day/item/stay). */
export type NoteTarget =
  | { kind: 'trip'; tripId: string }
  | { kind: 'day'; dayId: string }
  | { kind: 'item'; itemId: string }
  | { kind: 'stay'; stayId: string };

export function noteTargetOf(
  note: Pick<Note, 'trip_id' | 'day_id' | 'item_id' | 'stay_id'>,
): NoteTarget {
  if (note.item_id !== null) return { kind: 'item', itemId: note.item_id };
  if (note.stay_id !== null) return { kind: 'stay', stayId: note.stay_id };
  if (note.day_id !== null) return { kind: 'day', dayId: note.day_id };
  return { kind: 'trip', tripId: note.trip_id };
}

/**
 * A pinned note with what the overview needs for its source label: the target plus the title of an
 * item/stay (or the day's own title) and the day's date. Titles are null when the record has none.
 */
export interface PinnedNote {
  note: Note;
  target: NoteTarget;
  title: string | null;
  date: string | null;
}
