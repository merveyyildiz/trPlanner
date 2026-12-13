import { StayCreatePatch, StayUpdatePatch, stayCostIssue, stayDatesIssue } from '@trplanner/shared';
import type { StayRow } from '../../db/schema.js';
import { tombstoneNotesOfStay } from '../notes/apply.js';
import { tombstoneExpensesOfStay } from '../expenses/apply.js';
import { tombstoneRemindersOfStay } from '../reminders/apply.js';
import { findTrip } from '../trips/lookup.js';
import {
  baseWire,
  invalid,
  makeApplier,
  notFound,
  type ApplyContext,
  type EntityApplier,
  type EntitySpec,
  type Wire,
} from '../sync/runner.js';
import * as repo from './repository.js';

// Stay rules (ADR 0018). Stays are independent of trip days: removing a day never touches them.
// Whether a stay stays inside the trip's dates is a client rule, not enforced here, so a trip-date
// edit made on another device can never turn an offline stay mutation into a permanent rejection.

export function stayToWire(row: StayRow): Wire {
  return {
    ...baseWire(row),
    trip_id: row.tripId,
    name: row.name,
    address: row.address,
    timezone: row.timezone,
    check_in_date: row.checkInDate,
    check_in_time: row.checkInTime,
    check_out_date: row.checkOutDate,
    check_out_time: row.checkOutTime,
    booking_ref: row.bookingRef,
    booking_url: row.bookingUrl,
    cost_minor: row.costMinor,
    cost_currency: row.costCurrency,
  };
}

const staySpec: EntitySpec<StayRow, StayCreatePatch, StayUpdatePatch> = {
  label: 'Stay',
  createSchema: StayCreatePatch,
  updateSchema: StayUpdatePatch,
  toWire: stayToWire,
  find: (ctx, id) => repo.findStayById(ctx.db, ctx.userId, id),

  async create(ctx, id, patch) {
    const trip = await findTrip(ctx.db, ctx.userId, patch.trip_id);
    if (!trip || trip.deletedAt !== null) return notFound('Trip');
    const serverSeq = await ctx.allocateSeq();
    return repo.insertStay(
      ctx.db,
      ctx.userId,
      {
        id,
        tripId: patch.trip_id,
        name: patch.name,
        address: patch.address,
        timezone: patch.timezone,
        checkInDate: patch.check_in_date,
        checkInTime: patch.check_in_time,
        checkOutDate: patch.check_out_date,
        checkOutTime: patch.check_out_time,
        bookingRef: patch.booking_ref,
        bookingUrl: patch.booking_url,
        costMinor: patch.cost_minor,
        costCurrency: patch.cost_currency,
      },
      serverSeq,
    );
  },

  async update(ctx, current, patch) {
    // The schema checks what the patch alone proves; a patch that moves only one date is judged
    // against the stored other date.
    const issue =
      stayDatesIssue({
        check_in_date: patch.check_in_date ?? current.checkInDate,
        check_out_date: patch.check_out_date ?? current.checkOutDate,
      }) ??
      stayCostIssue({
        cost_minor: patch.cost_minor !== undefined ? patch.cost_minor : current.costMinor,
        cost_currency:
          patch.cost_currency !== undefined ? patch.cost_currency : current.costCurrency,
      });
    if (issue) invalid(issue);

    const serverSeq = await ctx.allocateSeq();
    return repo.updateStay(
      ctx.db,
      ctx.userId,
      current.id,
      current.version,
      {
        name: patch.name,
        address: patch.address,
        timezone: patch.timezone,
        checkInDate: patch.check_in_date,
        checkInTime: patch.check_in_time,
        checkOutDate: patch.check_out_date,
        checkOutTime: patch.check_out_time,
        bookingRef: patch.booking_ref,
        bookingUrl: patch.booking_url,
        costMinor: patch.cost_minor,
        costCurrency: patch.cost_currency,
      },
      serverSeq,
    );
  },

  // The stay's notes are tombstoned in the same transaction so their deletes sync too.
  async remove(ctx, current) {
    const deletedAt = new Date();
    const serverSeq = await ctx.allocateSeq();
    const row = await repo.updateStay(
      ctx.db,
      ctx.userId,
      current.id,
      current.version,
      { deletedAt },
      serverSeq,
    );
    if (row) {
      await tombstoneNotesOfStay(ctx, current.id, deletedAt);
      await tombstoneRemindersOfStay(ctx, current.id, deletedAt);
      await tombstoneExpensesOfStay(ctx, current.id, deletedAt);
    }
    return row;
  },
};

export const stayApplier: EntityApplier = makeApplier('stays', staySpec, repo.listStayChangesSince);

/** Trip soft-delete: every live stay gets its own tombstone (version bump + server_seq). */
export async function tombstoneStaysOfTrip(
  ctx: ApplyContext,
  tripId: string,
  deletedAt: Date,
): Promise<void> {
  for (const stay of await repo.findLiveStaysByTrip(ctx.db, ctx.userId, tripId)) {
    await repo.updateStay(
      ctx.db,
      ctx.userId,
      stay.id,
      stay.version,
      { deletedAt },
      await ctx.allocateSeq(),
    );
  }
}
