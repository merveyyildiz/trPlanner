import type { SQLiteDatabase } from 'expo-sqlite';
import { randomUUID } from 'expo-crypto';
import { NOTE_BODY_MAX, NoteCreatePatch, NoteUpdatePatch } from '@trplanner/shared';

import { emitLocalWrite } from '@/features/data/data-events';
import { runInTransaction } from '@/features/data/write-queue';
import { getItemById } from '@/features/itinerary/repository';
import { getStayById } from '@/features/stays/repository';
import {
  diffFields,
  enqueue,
  parseOrThrow,
  ValidationError,
} from '@/features/trips/mutation-helpers';
import { getTripById, getTripDayById } from '@/features/trips/trip-repository';

import { getLiveNote, softDeleteNote, upsertNote } from './repository';
import type { Note, NoteTarget } from './types';

export { ValidationError };

// One transaction per operation: note row + outbox entry. The target is fixed at create (the
// server rejects any other change, ADR 0017); only body and pinned are editable.

export const NOTE_MESSAGES = {
  empty: 'Not boş olamaz.',
  tooLong: `Not en fazla ${NOTE_BODY_MAX.toLocaleString('tr-TR')} karakter olabilir.`,
  targetNotFound: 'Notun ekleneceği kayıt bulunamadı.',
  notFound: 'Not bulunamadı.',
} as const;

export interface CreateNoteInput {
  target: NoteTarget;
  body: string;
  pinned?: boolean;
}

export interface UpdateNoteInput {
  body?: string;
  pinned?: boolean;
}

/** Leading/trailing whitespace carries no meaning in a note; inner line breaks are kept as typed. */
function cleanBody(body: string): string {
  const trimmed = body.trim();
  if (trimmed === '') {
    throw new ValidationError(NOTE_MESSAGES.empty);
  }
  if (trimmed.length > NOTE_BODY_MAX) {
    throw new ValidationError(NOTE_MESSAGES.tooLong);
  }
  return trimmed;
}

/** The trip id and the one populated target column; a missing or deleted target is an error. */
async function resolveTarget(
  tx: SQLiteDatabase,
  target: NoteTarget,
): Promise<{
  trip_id: string;
  day_id: string | null;
  item_id: string | null;
  stay_id: string | null;
}> {
  const none = { day_id: null, item_id: null, stay_id: null };
  switch (target.kind) {
    case 'trip': {
      if ((await getTripById(tx, target.tripId)) === null) {
        throw new ValidationError(NOTE_MESSAGES.targetNotFound);
      }
      return { trip_id: target.tripId, ...none };
    }
    case 'day': {
      const day = await getTripDayById(tx, target.dayId);
      if (day === null) throw new ValidationError(NOTE_MESSAGES.targetNotFound);
      return { trip_id: day.trip_id, ...none, day_id: day.id };
    }
    case 'item': {
      const item = await getItemById(tx, target.itemId);
      if (item === null) throw new ValidationError(NOTE_MESSAGES.targetNotFound);
      return { trip_id: item.trip_id, ...none, item_id: item.id };
    }
    case 'stay': {
      const stay = await getStayById(tx, target.stayId);
      if (stay === null) throw new ValidationError(NOTE_MESSAGES.targetNotFound);
      return { trip_id: stay.trip_id, ...none, stay_id: stay.id };
    }
    default: {
      const unreachable: never = target;
      return unreachable;
    }
  }
}

export async function createNote(db: SQLiteDatabase, input: CreateNoteInput): Promise<string> {
  const id = randomUUID();
  const now = new Date().toISOString();
  await runInTransaction(db, async (tx) => {
    const patch = parseOrThrow(NoteCreatePatch, {
      ...(await resolveTarget(tx, input.target)),
      body: cleanBody(input.body),
      pinned: input.pinned ?? false,
    });
    await upsertNote(tx, {
      id,
      ...patch,
      version: 0,
      server_seq: 0,
      created_at: now,
      updated_at: now,
      deleted_at: null,
    });
    await enqueue(tx, {
      entity: 'notes',
      entityId: id,
      op: 'create',
      patch,
      baseVersion: 0,
      baseSnapshot: {},
      now,
    });
  });
  emitLocalWrite();
  return id;
}

/** Edits body and/or pinned. Only changed fields are queued; no change writes nothing. */
export async function updateNote(
  db: SQLiteDatabase,
  id: string,
  input: UpdateNoteInput,
): Promise<void> {
  const now = new Date().toISOString();
  const changedSomething = await runInTransaction(db, async (tx) => {
    const current = await getLiveNote(tx, id);
    if (current === null) {
      throw new ValidationError(NOTE_MESSAGES.notFound);
    }
    const patch = parseOrThrow(NoteUpdatePatch, {
      body: input.body === undefined ? undefined : cleanBody(input.body),
      pinned: input.pinned,
    });
    const { changed, snapshot } = diffFields<Note>(current, patch);
    if (Object.keys(changed).length === 0) {
      return false;
    }
    await upsertNote(tx, { ...current, ...changed, updated_at: now });
    await enqueue(tx, {
      entity: 'notes',
      entityId: id,
      op: 'update',
      patch: changed,
      baseVersion: current.version,
      baseSnapshot: snapshot,
      now,
    });
    return true;
  });
  if (changedSomething) {
    emitLocalWrite();
  }
}

export async function deleteNote(db: SQLiteDatabase, id: string): Promise<void> {
  const now = new Date().toISOString();
  const deleted = await runInTransaction(db, async (tx) => {
    const note = await getLiveNote(tx, id);
    if (note === null) {
      return false;
    }
    await softDeleteNote(tx, id, now);
    await enqueue(tx, {
      entity: 'notes',
      entityId: id,
      op: 'delete',
      patch: {},
      baseVersion: note.version,
      baseSnapshot: {},
      now,
    });
    return true;
  });
  if (deleted) {
    emitLocalWrite();
  }
}
