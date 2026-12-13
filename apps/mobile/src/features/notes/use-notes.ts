import { useDbQuery } from '@/features/data/use-db-query';

import { getNotesForTarget, getPinnedNotesByTripId, getVisibleNoteById } from './repository';
import type { Note, NoteTarget, PinnedNote } from './types';

// UI reads from SQLite only; writes go through ./operations.

export function targetKey(target: NoteTarget): string {
  switch (target.kind) {
    case 'trip':
      return `trip:${target.tripId}`;
    case 'day':
      return `day:${target.dayId}`;
    case 'item':
      return `item:${target.itemId}`;
    case 'stay':
      return `stay:${target.stayId}`;
    default: {
      const unreachable: never = target;
      return unreachable;
    }
  }
}

/** The notes of one target (trip, day, item or stay), newest edit first. */
export function useNotes(target: NoteTarget): {
  notes: Note[];
  loading: boolean;
  error: Error | null;
  refresh: () => void;
} {
  const query = useDbQuery((db) => getNotesForTarget(db, target), [targetKey(target)]);
  return {
    notes: query.data ?? [],
    loading: query.loading,
    error: query.error,
    refresh: query.refresh,
  };
}

/** Pinned notes of every level of a trip, newest edit first, each with its source label input. */
export function usePinnedNotes(tripId: string): {
  pinned: PinnedNote[];
  loading: boolean;
  error: Error | null;
  refresh: () => void;
} {
  const query = useDbQuery((db) => getPinnedNotesByTripId(db, tripId), [tripId]);
  return {
    pinned: query.data ?? [],
    loading: query.loading,
    error: query.error,
    refresh: query.refresh,
  };
}

/** One note for its editor; `note` is null once it is deleted (here or on another device). */
export function useNote(noteId: string | null): {
  note: Note | null;
  loading: boolean;
  error: Error | null;
  refresh: () => void;
} {
  const query = useDbQuery(
    async (db) => (noteId === null ? null : getVisibleNoteById(db, noteId)),
    [noteId],
  );
  return {
    note: query.data ?? null,
    loading: query.loading,
    error: query.error,
    refresh: query.refresh,
  };
}
