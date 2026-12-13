import { NoteCreatePatch, NoteUpdatePatch } from '@trplanner/shared';
import type { NoteRow } from '../../db/schema.js';
import { findItem } from '../itinerary/lookup.js';
import { findStay } from '../stays/lookup.js';
import { findDay, findTrip } from '../trips/lookup.js';
import {
  baseWire,
  makeApplier,
  notFound,
  type ApplyContext,
  type EntityApplier,
  type EntitySpec,
  type Wire,
} from '../sync/runner.js';
import * as repo from './repository.js';

// Note rules (ADR 0017). Plain text, exclusive-arc targets. A note's target is immutable after
// create; the only server-side change is re-targeting to the trip when its day is removed.

export function noteToWire(row: NoteRow): Wire {
  return {
    ...baseWire(row),
    trip_id: row.tripId,
    day_id: row.dayId,
    item_id: row.itemId,
    stay_id: row.stayId,
    body: row.body,
    pinned: row.pinned,
  };
}

interface ResolvedTarget {
  dayId: string | null;
  itemId: string | null;
  stayId: string | null;
}

// Every referenced target must belong to the same user and the same trip, else "not found" (never
// reveals that the row exists). A removed target (day, item or stay) is not an error: the user did
// nothing wrong, so the note is re-targeted to the trip and kept live, mirroring how items on a
// removed day become ideas (ADR 0012 rule 3d). Typed text is never stored only as a tombstone
// (ADR 0017 amendment 2026-12-13).
async function resolveTarget(ctx: ApplyContext, patch: NoteCreatePatch): Promise<ResolvedTarget> {
  const none: ResolvedTarget = { dayId: null, itemId: null, stayId: null };
  if (patch.day_id !== null) {
    const day = await findDay(ctx.db, ctx.userId, patch.day_id);
    if (!day || day.tripId !== patch.trip_id) return notFound('Day');
    return day.deletedAt === null ? { ...none, dayId: day.id } : none;
  }
  if (patch.item_id !== null) {
    const item = await findItem(ctx.db, ctx.userId, patch.item_id);
    if (!item || item.tripId !== patch.trip_id) return notFound('Item');
    return item.deletedAt === null ? { ...none, itemId: item.id } : none;
  }
  if (patch.stay_id !== null) {
    const stay = await findStay(ctx.db, ctx.userId, patch.stay_id);
    if (!stay || stay.tripId !== patch.trip_id) return notFound('Stay');
    return stay.deletedAt === null ? { ...none, stayId: stay.id } : none;
  }
  return none;
}

const noteSpec: EntitySpec<NoteRow, NoteCreatePatch, NoteUpdatePatch> = {
  label: 'Note',
  createSchema: NoteCreatePatch,
  updateSchema: NoteUpdatePatch,
  toWire: noteToWire,
  find: (ctx, id) => repo.findNoteById(ctx.db, ctx.userId, id),

  async create(ctx, id, patch) {
    const trip = await findTrip(ctx.db, ctx.userId, patch.trip_id);
    if (!trip || trip.deletedAt !== null) return notFound('Trip');
    const target = await resolveTarget(ctx, patch);
    const serverSeq = await ctx.allocateSeq();
    return repo.insertNote(
      ctx.db,
      ctx.userId,
      {
        id,
        tripId: patch.trip_id,
        dayId: target.dayId,
        itemId: target.itemId,
        stayId: target.stayId,
        body: patch.body,
        pinned: patch.pinned,
        deletedAt: null,
      },
      serverSeq,
    );
  },

  async update(ctx, current, patch) {
    const serverSeq = await ctx.allocateSeq();
    return repo.updateNote(
      ctx.db,
      ctx.userId,
      current.id,
      current.version,
      { body: patch.body, pinned: patch.pinned },
      serverSeq,
    );
  },

  async remove(ctx, current) {
    const serverSeq = await ctx.allocateSeq();
    return repo.updateNote(
      ctx.db,
      ctx.userId,
      current.id,
      current.version,
      { deletedAt: new Date() },
      serverSeq,
    );
  },
};

export const noteApplier: EntityApplier = makeApplier('notes', noteSpec, repo.listNoteChangesSince);

// ---- cascades called by the trips, itinerary and stays modules --------------------------

async function tombstoneNotes(
  ctx: ApplyContext,
  column: 'tripId' | 'itemId' | 'stayId',
  targetId: string,
  deletedAt: Date,
): Promise<void> {
  for (const note of await repo.findLiveNotesByTarget(ctx.db, ctx.userId, column, targetId)) {
    await repo.updateNote(
      ctx.db,
      ctx.userId,
      note.id,
      note.version,
      { deletedAt },
      await ctx.allocateSeq(),
    );
  }
}

/** Trip soft-delete: every live note of the trip (any level) gets its own tombstone. */
export function tombstoneNotesOfTrip(
  ctx: ApplyContext,
  tripId: string,
  deletedAt: Date,
): Promise<void> {
  return tombstoneNotes(ctx, 'tripId', tripId, deletedAt);
}

/** Item soft-delete: the item's notes are tombstoned in the same transaction. */
export function tombstoneNotesOfItem(
  ctx: ApplyContext,
  itemId: string,
  deletedAt: Date,
): Promise<void> {
  return tombstoneNotes(ctx, 'itemId', itemId, deletedAt);
}

/** Stay soft-delete: the stay's notes are tombstoned in the same transaction. */
export function tombstoneNotesOfStay(
  ctx: ApplyContext,
  stayId: string,
  deletedAt: Date,
): Promise<void> {
  return tombstoneNotes(ctx, 'stayId', stayId, deletedAt);
}

/**
 * Day removed (for instance by a trip-date change): its notes move to the trip (day_id NULL), each
 * with its own version bump and server_seq so devices pull the move. Nothing typed is lost.
 */
export async function moveNotesOfDayToTrip(ctx: ApplyContext, dayId: string): Promise<void> {
  for (const note of await repo.findLiveNotesByTarget(ctx.db, ctx.userId, 'dayId', dayId)) {
    await repo.updateNote(
      ctx.db,
      ctx.userId,
      note.id,
      note.version,
      { dayId: null },
      await ctx.allocateSeq(),
    );
  }
}
