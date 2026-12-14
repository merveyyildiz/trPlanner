import type { SQLiteDatabase } from 'expo-sqlite';
import { randomUUID } from 'expo-crypto';
import { StayCreatePatch, StayUpdatePatch, stayCostIssue, stayDatesIssue } from '@trplanner/shared';

import { emitLocalWrite } from '@/features/data/data-events';
import { runInTransaction } from '@/features/data/write-queue';
import { deleteDocumentsOfTarget, unlinkDocumentsOfTarget } from '@/features/documents/operations';
import { dropQueuedExpenseWrites } from '@/features/expenses/cascade';
import { unlinkExpensesOfTarget } from '@/features/expenses/operations';
import { dropQueuedNoteWrites } from '@/features/notes/cascade';
import { dropQueuedReminderWrites } from '@/features/reminders/cascade';
import {
  diffFields,
  enqueue,
  parseOrThrow,
  ValidationError,
} from '@/features/trips/mutation-helpers';
import { getDayByTripAndDate, getTripById } from '@/features/trips/trip-repository';
import type { Trip } from '@/features/trips/trip-types';

import { getStayById, softDeleteStay, upsertStay } from './repository';
import type { Stay } from './types';

export { ValidationError };

// One transaction per operation: stay row + outbox entry. Only the stay is stored; check-in,
// check-out and the "staying at" band are derived when a day renders (ADR 0018).

export const STAY_MESSAGES = {
  outsideTrip: 'Konaklama gezinin tarihleri içinde olmalı.',
  notFound: 'Konaklama bulunamadı.',
} as const;

export interface CreateStayInput {
  tripId: string;
  name: string;
  address?: string | null;
  /** `YYYY-MM-DD`. */
  checkInDate: string;
  /** `HH:mm` or null/undefined when unknown. */
  checkInTime?: string | null;
  checkOutDate: string;
  checkOutTime?: string | null;
  bookingRef?: string | null;
  bookingUrl?: string | null;
  costMinor?: number | null;
  costCurrency?: string | null;
}

export type UpdateStayInput = Partial<Omit<CreateStayInput, 'tripId'>>;

// UI rule, not a server rule (see contracts/stays.ts): a stay stays within the trip's own dates.
// An undated trip (or a missing bound) has nothing to compare against.
function assertWithinTrip(trip: Trip, checkIn: string, checkOut: string): void {
  if (trip.start_date !== null && checkIn < trip.start_date) {
    throw new ValidationError(STAY_MESSAGES.outsideTrip);
  }
  if (trip.end_date !== null && checkOut > trip.end_date) {
    throw new ValidationError(STAY_MESSAGES.outsideTrip);
  }
}

/** The hotel's zone: the check-in day's zone (its destination's), else the trip's (ADR 0013). */
async function defaultZone(tx: SQLiteDatabase, trip: Trip, checkInDate: string): Promise<string> {
  const day = await getDayByTripAndDate(tx, trip.id, checkInDate);
  return day?.timezone ?? trip.primary_timezone;
}

export async function createStay(db: SQLiteDatabase, input: CreateStayInput): Promise<string> {
  const id = randomUUID();
  const now = new Date().toISOString();

  await runInTransaction(db, async (tx) => {
    const trip = await getTripById(tx, input.tripId);
    if (trip === null) {
      throw new ValidationError('Trip not found');
    }
    const patch = parseOrThrow(StayCreatePatch, {
      trip_id: input.tripId,
      name: input.name,
      address: input.address ?? null,
      timezone: await defaultZone(tx, trip, input.checkInDate),
      check_in_date: input.checkInDate,
      check_in_time: input.checkInTime ?? null,
      check_out_date: input.checkOutDate,
      check_out_time: input.checkOutTime ?? null,
      booking_ref: input.bookingRef ?? null,
      booking_url: input.bookingUrl ?? null,
      cost_minor: input.costMinor ?? null,
      cost_currency: input.costCurrency ?? null,
    });
    assertWithinTrip(trip, patch.check_in_date, patch.check_out_date);
    await upsertStay(tx, {
      id,
      ...patch,
      version: 0,
      server_seq: 0,
      created_at: now,
      updated_at: now,
      deleted_at: null,
    });
    await enqueue(tx, {
      entity: 'stays',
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

/** Edits a stay in place. Only changed fields are queued; cost amount and currency go together. */
export async function updateStay(
  db: SQLiteDatabase,
  id: string,
  input: UpdateStayInput,
): Promise<void> {
  const now = new Date().toISOString();
  const changedSomething = await runInTransaction(db, async (tx) => {
    const current = await getStayById(tx, id);
    if (current === null) {
      throw new ValidationError(STAY_MESSAGES.notFound);
    }
    const costTouched = input.costMinor !== undefined || input.costCurrency !== undefined;
    const patch = parseOrThrow(StayUpdatePatch, {
      name: input.name,
      address: input.address,
      check_in_date: input.checkInDate,
      check_in_time: input.checkInTime,
      check_out_date: input.checkOutDate,
      check_out_time: input.checkOutTime,
      booking_ref: input.bookingRef,
      booking_url: input.bookingUrl,
      // The half the caller did not mention keeps its current value; the pair is validated whole.
      cost_minor: costTouched
        ? input.costMinor !== undefined
          ? input.costMinor
          : current.cost_minor
        : undefined,
      cost_currency: costTouched
        ? input.costCurrency !== undefined
          ? input.costCurrency
          : current.cost_currency
        : undefined,
    });
    const { changed, snapshot } = diffFields(current, patch);
    if (Object.keys(changed).length === 0) {
      return false;
    }
    // A pair goes out whole when either half changed (the server rejects half a pair).
    if ('cost_minor' in changed || 'cost_currency' in changed) {
      for (const field of ['cost_minor', 'cost_currency'] as const) {
        changed[field] = patch[field] ?? null;
        snapshot[field] = current[field];
      }
    }
    const trip = await getTripById(tx, current.trip_id);
    if (trip === null) {
      throw new ValidationError('Trip not found');
    }
    // A zone the user never overrode (still the old check-in day's default) follows the check-in
    // date to its new day, which may sit in another destination's zone.
    const newCheckIn = changed.check_in_date;
    if (typeof newCheckIn === 'string') {
      const oldDefault = await defaultZone(tx, trip, current.check_in_date);
      if (current.timezone === oldDefault) {
        const newDefault = await defaultZone(tx, trip, newCheckIn);
        if (newDefault !== current.timezone) {
          changed.timezone = newDefault;
          snapshot.timezone = current.timezone;
        }
      }
    }
    const next: Stay = { ...current, ...changed, updated_at: now };
    const dates = stayDatesIssue(next);
    if (dates !== null) {
      throw new ValidationError(dates);
    }
    const cost = stayCostIssue(next);
    if (cost !== null) {
      throw new ValidationError(cost);
    }
    assertWithinTrip(trip, next.check_in_date, next.check_out_date);

    await upsertStay(tx, next);
    await enqueue(tx, {
      entity: 'stays',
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

/** `keepExpenses` / `keepDocuments`: see `deleteItem` in itinerary/operations. */
export async function deleteStay(
  db: SQLiteDatabase,
  id: string,
  options: { keepExpenses?: boolean; keepDocuments?: boolean } = {},
): Promise<void> {
  const now = new Date().toISOString();
  const deleted = await runInTransaction(db, async (tx) => {
    const stay = await getStayById(tx, id);
    if (stay === null) {
      return false;
    }
    // Its notes are hidden by their live-parent join and tombstoned by the server's cascade; only
    // never-sent ones are dropped here (notes/cascade.ts).
    if (options.keepExpenses === true) {
      await unlinkExpensesOfTarget(tx, { kind: 'stay', stayId: id }, stay.name, now);
    }
    if (options.keepDocuments === true) {
      await unlinkDocumentsOfTarget(tx, { kind: 'stay', stayId: id });
    } else {
      await deleteDocumentsOfTarget(tx, { kind: 'stay', stayId: id }, now);
    }
    if (stay.version === 0) {
      await dropQueuedNoteWrites(tx, { stayId: id }, now);
      await dropQueuedReminderWrites(tx, { stayId: id }, now);
      if (options.keepExpenses !== true) {
        await dropQueuedExpenseWrites(tx, { stayId: id }, now);
      }
    }
    await softDeleteStay(tx, id, now);
    await enqueue(tx, {
      entity: 'stays',
      entityId: id,
      op: 'delete',
      patch: {},
      baseVersion: stay.version,
      baseSnapshot: {},
      now,
    });
    return true;
  });
  if (deleted) {
    emitLocalWrite();
  }
}
