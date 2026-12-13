import { ReminderCreatePatch, ReminderUpdatePatch } from '@trplanner/shared';
import type { ReminderRow } from '../../db/schema.js';
import { findItem } from '../itinerary/lookup.js';
import { findStay } from '../stays/lookup.js';
import { findTrip } from '../trips/lookup.js';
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

// Reminder rules (ADR 0021). Offset-only; target and anchor are immutable after create. Shape rules
// (one target, anchor matches target, offset 0..10080) are validated by the shared Zod schema and
// backed by DB CHECKs, so a bad push is a rejected mutation and never a database error. There is no
// per-target count rule: the 5-per-target limit is a device UI rule only.

export function reminderToWire(row: ReminderRow): Wire {
  return {
    ...baseWire(row),
    trip_id: row.tripId,
    item_id: row.itemId,
    stay_id: row.stayId,
    anchor: row.anchor,
    offset_minutes: row.offsetMinutes,
    enabled: row.enabled,
  };
}

// The target must belong to the same user and the same trip, else "not found" (never reveals that
// the row exists). Returns whether the target is already deleted: such a reminder is stored already
// tombstoned (ADR 0021 Part 4) because a reminder of a deleted event has no meaning and no user text
// to preserve.
async function targetIsDeleted(ctx: ApplyContext, patch: ReminderCreatePatch): Promise<boolean> {
  if (patch.item_id !== null) {
    const item = await findItem(ctx.db, ctx.userId, patch.item_id);
    if (!item || item.tripId !== patch.trip_id) return notFound('Item');
    return item.deletedAt !== null;
  }
  if (patch.stay_id !== null) {
    const stay = await findStay(ctx.db, ctx.userId, patch.stay_id);
    if (!stay || stay.tripId !== patch.trip_id) return notFound('Stay');
    return stay.deletedAt !== null;
  }
  return notFound('Target');
}

const reminderSpec: EntitySpec<ReminderRow, ReminderCreatePatch, ReminderUpdatePatch> = {
  label: 'Reminder',
  createSchema: ReminderCreatePatch,
  updateSchema: ReminderUpdatePatch,
  toWire: reminderToWire,
  find: (ctx, id) => repo.findReminderById(ctx.db, ctx.userId, id),

  async create(ctx, id, patch) {
    const trip = await findTrip(ctx.db, ctx.userId, patch.trip_id);
    if (!trip || trip.deletedAt !== null) return notFound('Trip');
    const deleted = await targetIsDeleted(ctx, patch);
    const serverSeq = await ctx.allocateSeq();
    return repo.insertReminder(
      ctx.db,
      ctx.userId,
      {
        id,
        tripId: patch.trip_id,
        itemId: patch.item_id,
        stayId: patch.stay_id,
        anchor: patch.anchor,
        offsetMinutes: patch.offset_minutes,
        enabled: patch.enabled,
        deletedAt: deleted ? new Date() : null,
      },
      serverSeq,
    );
  },

  async update(ctx, current, patch) {
    const serverSeq = await ctx.allocateSeq();
    return repo.updateReminder(
      ctx.db,
      ctx.userId,
      current.id,
      current.version,
      { offsetMinutes: patch.offset_minutes, enabled: patch.enabled },
      serverSeq,
    );
  },

  async remove(ctx, current) {
    const serverSeq = await ctx.allocateSeq();
    return repo.updateReminder(
      ctx.db,
      ctx.userId,
      current.id,
      current.version,
      { deletedAt: new Date() },
      serverSeq,
    );
  },
};

export const reminderApplier: EntityApplier = makeApplier(
  'reminders',
  reminderSpec,
  repo.listReminderChangesSince,
);

// ---- cascades called by the trips, itinerary and stays modules --------------------------

async function tombstoneReminders(
  ctx: ApplyContext,
  column: 'tripId' | 'itemId' | 'stayId',
  targetId: string,
  deletedAt: Date,
): Promise<void> {
  for (const reminder of await repo.findLiveRemindersByTarget(
    ctx.db,
    ctx.userId,
    column,
    targetId,
  )) {
    await repo.updateReminder(
      ctx.db,
      ctx.userId,
      reminder.id,
      reminder.version,
      { deletedAt },
      await ctx.allocateSeq(),
    );
  }
}

/** Trip soft-delete: every live reminder of the trip gets its own tombstone. */
export function tombstoneRemindersOfTrip(
  ctx: ApplyContext,
  tripId: string,
  deletedAt: Date,
): Promise<void> {
  return tombstoneReminders(ctx, 'tripId', tripId, deletedAt);
}

/** Item soft-delete: the item's reminders are tombstoned in the same transaction. */
export function tombstoneRemindersOfItem(
  ctx: ApplyContext,
  itemId: string,
  deletedAt: Date,
): Promise<void> {
  return tombstoneReminders(ctx, 'itemId', itemId, deletedAt);
}

/** Stay soft-delete: the stay's reminders (check-in and check-out) are tombstoned together. */
export function tombstoneRemindersOfStay(
  ctx: ApplyContext,
  stayId: string,
  deletedAt: Date,
): Promise<void> {
  return tombstoneReminders(ctx, 'stayId', stayId, deletedAt);
}
