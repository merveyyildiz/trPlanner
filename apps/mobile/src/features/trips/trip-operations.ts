import type { SQLiteDatabase } from 'expo-sqlite';
import { randomUUID } from 'expo-crypto';
import {
  DestinationCreatePatch,
  DestinationUpdatePatch,
  TripCreatePatch,
  TripDayCreatePatch,
  TripUpdatePatch,
  computeDayChanges,
  generateDays,
  isIanaZone,
  isIsoDate,
  sortKeyAfter,
  type IanaZone,
  type IsoDate,
} from '@trplanner/shared';

import { emitLocalWrite } from '@/features/data/data-events';
import { runInTransaction } from '@/features/data/write-queue';
import {
  getIdeasByTripId,
  getItemsByDayId,
  getItemsByTripId,
  upsertItem,
} from '@/features/itinerary/repository';
import { getStaysByTripId } from '@/features/stays/repository';

import { diffFields, enqueue, parseOrThrow, ValidationError } from './mutation-helpers';
import {
  getDaysByTripId,
  getDestinationById,
  getDestinationsByTripId,
  getTripById,
  softDeleteDestination,
  softDeleteTrip,
  softDeleteTripDay,
  upsertDestination,
  upsertTrip,
  upsertTripDay,
} from './trip-repository';
import type { Destination, Trip, TripDay } from './trip-types';

export { ValidationError };

// Every operation is one SQLite transaction: row change + outbox entry commit together or not at
// all, so an app kill can never leave an edit that will not sync (or a sync entry without an edit).

// Guards against a typo such as year 2062 queueing thousands of day rows on the device.
export const MAX_TRIP_DAYS = 366;

function assertDateOrder(start: string | null, end: string | null): void {
  // ISO dates compare correctly as strings.
  if (start !== null && end !== null && end < start) {
    throw new ValidationError('end_date must be on or after start_date');
  }
}

// ---- trips ------------------------------------------------------------------------------

export interface CreateTripInput {
  name: string;
  startDate?: string | null;
  endDate?: string | null;
  primaryTimezone: string;
  coverUrl?: string | null;
  // The destination city picked in the form (ADR 0013); becomes the trip's first destination.
  destination?: DestinationInput;
}

export interface DestinationInput {
  name: string;
  countryCode: string | null;
  timezone: string;
}

function dayCount(start: IsoDate, end: IsoDate, timezone: IanaZone): number {
  return generateDays(start, end, timezone).length;
}

async function createDayRow(
  tx: SQLiteDatabase,
  tripId: string,
  date: string,
  timezone: string,
  now: string,
): Promise<void> {
  const patch = parseOrThrow(TripDayCreatePatch, {
    trip_id: tripId,
    date,
    timezone,
    title: null,
    destination_id: null,
  });
  const id = randomUUID();
  const row: TripDay = {
    id,
    trip_id: patch.trip_id,
    date: patch.date,
    timezone: patch.timezone,
    title: patch.title,
    destination_id: patch.destination_id,
    version: 0,
    server_seq: 0,
    created_at: now,
    updated_at: now,
    deleted_at: null,
  };
  await upsertTripDay(tx, row);
  await enqueue(tx, {
    entity: 'trip_days',
    entityId: id,
    op: 'create',
    patch,
    baseVersion: 0,
    baseSnapshot: {},
    now,
  });
}

// Rule 3d (ADR 0012): items of a removed day are not deleted; they move to Fikirler with their
// times kept, in the same transaction as the day tombstone. They get fresh keys at the end of the
// ideas list so that ideas keep a well-defined order.
async function moveDayItemsToIdeas(
  tx: SQLiteDatabase,
  tripId: string,
  dayId: string,
  now: string,
): Promise<void> {
  const items = await getItemsByDayId(tx, dayId);
  if (items.length === 0) {
    return;
  }
  let lastKey = (await getIdeasByTripId(tx, tripId)).at(-1)?.sort_key ?? null;
  for (const item of items) {
    const sortKey = sortKeyAfter(lastKey);
    lastKey = sortKey;
    await upsertItem(tx, { ...item, day_id: null, sort_key: sortKey, updated_at: now });
    await enqueue(tx, {
      entity: 'itinerary_items',
      entityId: item.id,
      op: 'update',
      patch: { day_id: null, sort_key: sortKey },
      baseVersion: item.version,
      baseSnapshot: { day_id: dayId, sort_key: item.sort_key },
      now,
    });
  }
}

async function insertDestination(
  tx: SQLiteDatabase,
  tripId: string,
  input: DestinationInput,
  now: string,
): Promise<string> {
  const siblings = await getDestinationsByTripId(tx, tripId);
  const patch = parseOrThrow(DestinationCreatePatch, {
    trip_id: tripId,
    name: input.name,
    country_code: input.countryCode,
    timezone: input.timezone,
    lat: null,
    lng: null,
    sort_key: sortKeyAfter(siblings.at(-1)?.sort_key ?? null),
  });
  const id = randomUUID();
  const row: Destination = {
    id,
    ...patch,
    version: 0,
    server_seq: 0,
    created_at: now,
    updated_at: now,
    deleted_at: null,
  };
  await upsertDestination(tx, row);
  await enqueue(tx, {
    entity: 'destinations',
    entityId: id,
    op: 'create',
    patch,
    baseVersion: 0,
    baseSnapshot: {},
    now,
  });
  return id;
}

/** Points the trip's first destination at the chosen city; creates it for older trips without one. */
async function syncFirstDestination(
  tx: SQLiteDatabase,
  tripId: string,
  input: DestinationInput,
  now: string,
): Promise<boolean> {
  const [first] = await getDestinationsByTripId(tx, tripId);
  if (first === undefined) {
    await insertDestination(tx, tripId, input, now);
    return true;
  }
  const patch = parseOrThrow(DestinationUpdatePatch, {
    name: input.name,
    country_code: input.countryCode,
    timezone: input.timezone,
  });
  const { changed, snapshot } = diffFields(first, patch);
  if (Object.keys(changed).length === 0) {
    return false;
  }
  await upsertDestination(tx, { ...first, ...changed, updated_at: now });
  await enqueue(tx, {
    entity: 'destinations',
    entityId: first.id,
    op: 'update',
    patch: changed,
    baseVersion: first.version,
    baseSnapshot: snapshot,
    now,
  });
  return true;
}

export async function createTrip(db: SQLiteDatabase, input: CreateTripInput): Promise<string> {
  const patch = parseOrThrow(TripCreatePatch, {
    name: input.name,
    start_date: input.startDate ?? null,
    end_date: input.endDate ?? null,
    primary_timezone: input.primaryTimezone,
    cover_url: input.coverUrl ?? null,
  });
  assertDateOrder(patch.start_date, patch.end_date);

  const timezone = patch.primary_timezone;
  const dated =
    patch.start_date !== null &&
    patch.end_date !== null &&
    isIsoDate(patch.start_date) &&
    isIsoDate(patch.end_date) &&
    isIanaZone(timezone);
  const dates =
    dated && patch.start_date !== null && patch.end_date !== null
      ? generateDays(patch.start_date as IsoDate, patch.end_date as IsoDate, timezone as IanaZone)
      : [];
  if (dates.length > MAX_TRIP_DAYS) {
    throw new ValidationError(`A trip can span at most ${MAX_TRIP_DAYS} days`);
  }

  const id = randomUUID();
  const now = new Date().toISOString();

  await runInTransaction(db, async (tx) => {
    const trip: Trip = {
      id,
      name: patch.name,
      start_date: patch.start_date,
      end_date: patch.end_date,
      primary_timezone: patch.primary_timezone,
      cover_url: patch.cover_url,
      version: 0,
      server_seq: 0,
      created_at: now,
      updated_at: now,
      deleted_at: null,
    };
    await upsertTrip(tx, trip);
    await enqueue(tx, {
      entity: 'trips',
      entityId: id,
      op: 'create',
      patch,
      baseVersion: 0,
      baseSnapshot: {},
      now,
    });
    if (input.destination !== undefined) {
      await insertDestination(tx, id, input.destination, now);
    }
    for (const day of dates) {
      await createDayRow(tx, id, day.date, day.timezone, now);
    }
  });
  emitLocalWrite();
  return id;
}

export interface UpdateTripPatch {
  name?: string;
  startDate?: string | null;
  endDate?: string | null;
  primaryTimezone?: string;
  coverUrl?: string | null;
  // Changing the city updates the first destination too. Existing days keep their timezones.
  destination?: DestinationInput;
}

export async function updateTrip(
  db: SQLiteDatabase,
  id: string,
  input: UpdateTripPatch,
): Promise<void> {
  const patch = parseOrThrow(TripUpdatePatch, {
    name: input.name,
    start_date: input.startDate,
    end_date: input.endDate,
    primary_timezone: input.primaryTimezone,
    cover_url: input.coverUrl,
  });
  const now = new Date().toISOString();

  const changedSomething = await runInTransaction(db, async (tx) => {
    const current = await getTripById(tx, id);
    if (current === null) {
      throw new ValidationError('Trip not found');
    }
    const { changed, snapshot } = diffFields(current, patch);
    const destinationChanged =
      input.destination === undefined
        ? false
        : await syncFirstDestination(tx, id, input.destination, now);
    if (Object.keys(changed).length === 0) {
      return destinationChanged;
    }
    const next: Trip = { ...current, ...changed, updated_at: now };
    assertDateOrder(next.start_date, next.end_date);

    const range =
      next.start_date !== null &&
      next.end_date !== null &&
      isIsoDate(next.start_date) &&
      isIsoDate(next.end_date)
        ? { start: next.start_date, end: next.end_date }
        : null;
    if (
      range !== null &&
      dayCount(range.start, range.end, next.primary_timezone as IanaZone) > MAX_TRIP_DAYS
    ) {
      throw new ValidationError(`A trip can span at most ${MAX_TRIP_DAYS} days`);
    }

    await upsertTrip(tx, next);
    await enqueue(tx, {
      entity: 'trips',
      entityId: id,
      op: 'update',
      patch: changed,
      baseVersion: current.version,
      baseSnapshot: snapshot,
      now,
    });

    // With a dated range, reconcile days. Existing in-range days are never touched; when the
    // dates are cleared the days stay, so nothing the user attached to them disappears.
    if (range !== null) {
      const existing = await getDaysByTripId(tx, id);
      const { daysToAdd, daysToRemove } = computeDayChanges(
        existing.map((day) => day.date as IsoDate),
        range.start,
        range.end,
      );
      for (const date of daysToAdd) {
        await createDayRow(tx, id, date, next.primary_timezone, now);
      }
      const removeSet = new Set<string>(daysToRemove);
      for (const day of existing.filter((d) => removeSet.has(d.date))) {
        await moveDayItemsToIdeas(tx, id, day.id, now);
        await softDeleteTripDay(tx, day.id, now);
        await enqueue(tx, {
          entity: 'trip_days',
          entityId: day.id,
          op: 'delete',
          patch: {},
          baseVersion: day.version,
          baseSnapshot: {},
          now,
        });
      }
    }
    return true;
  });
  if (changedSomething) {
    emitLocalWrite();
  }
}

export async function deleteTrip(db: SQLiteDatabase, id: string): Promise<void> {
  const now = new Date().toISOString();
  const deleted = await runInTransaction(db, async (tx) => {
    const trip = await getTripById(tx, id);
    if (trip === null) {
      return false;
    }
    const destinations = await getDestinationsByTripId(tx, id);
    const days = await getDaysByTripId(tx, id);
    const items = await getItemsByTripId(tx, id);
    const stays = await getStaysByTripId(tx, id);
    await softDeleteTrip(tx, id, now);
    // Children first, trip last. Transport details get no delete of their own: the server removes
    // them when their item (or the trip) is deleted, and a detail delete that applied while its
    // item delete conflicted would lose the detail for good when the user keeps the item.
    for (const item of items) {
      if (item.version === 0) {
        // The item's create/delete pair cancels out, so its detail's queued create must go too.
        await tx.runAsync(
          "DELETE FROM outbox WHERE entity = 'transport' AND entity_id = ? AND op = 'create'",
          item.id,
        );
      }
      await enqueue(tx, {
        entity: 'itinerary_items',
        entityId: item.id,
        op: 'delete',
        patch: {},
        baseVersion: item.version,
        baseSnapshot: {},
        now,
      });
    }
    for (const day of days) {
      await enqueue(tx, {
        entity: 'trip_days',
        entityId: day.id,
        op: 'delete',
        patch: {},
        baseVersion: day.version,
        baseSnapshot: {},
        now,
      });
    }
    for (const destination of destinations) {
      await enqueue(tx, {
        entity: 'destinations',
        entityId: destination.id,
        op: 'delete',
        patch: {},
        baseVersion: destination.version,
        baseSnapshot: {},
        now,
      });
    }
    for (const stay of stays) {
      await enqueue(tx, {
        entity: 'stays',
        entityId: stay.id,
        op: 'delete',
        patch: {},
        baseVersion: stay.version,
        baseSnapshot: {},
        now,
      });
    }
    await enqueue(tx, {
      entity: 'trips',
      entityId: id,
      op: 'delete',
      patch: {},
      baseVersion: trip.version,
      baseSnapshot: {},
      now,
    });
    return true;
  });
  if (deleted) {
    emitLocalWrite();
  }
}

// ---- destinations -----------------------------------------------------------------------

export interface CreateDestinationInput {
  tripId: string;
  name: string;
  countryCode?: string | null;
  timezone: string;
  lat?: number | null;
  lng?: number | null;
}

export async function createDestination(
  db: SQLiteDatabase,
  input: CreateDestinationInput,
): Promise<string> {
  const id = randomUUID();
  const now = new Date().toISOString();

  await runInTransaction(db, async (tx) => {
    const trip = await getTripById(tx, input.tripId);
    if (trip === null) {
      throw new ValidationError('Trip not found');
    }
    const siblings = await getDestinationsByTripId(tx, input.tripId);
    const patch = parseOrThrow(DestinationCreatePatch, {
      trip_id: input.tripId,
      name: input.name,
      country_code: input.countryCode ?? null,
      timezone: input.timezone,
      lat: input.lat ?? null,
      lng: input.lng ?? null,
      sort_key: sortKeyAfter(siblings.at(-1)?.sort_key ?? null),
    });
    const row: Destination = {
      id,
      ...patch,
      version: 0,
      server_seq: 0,
      created_at: now,
      updated_at: now,
      deleted_at: null,
    };
    await upsertDestination(tx, row);
    await enqueue(tx, {
      entity: 'destinations',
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

export interface UpdateDestinationPatch {
  name?: string;
  countryCode?: string | null;
  timezone?: string;
  lat?: number | null;
  lng?: number | null;
  sortKey?: string;
}

export async function updateDestination(
  db: SQLiteDatabase,
  id: string,
  input: UpdateDestinationPatch,
): Promise<void> {
  const patch = parseOrThrow(DestinationUpdatePatch, {
    name: input.name,
    country_code: input.countryCode,
    timezone: input.timezone,
    lat: input.lat,
    lng: input.lng,
    sort_key: input.sortKey,
  });
  const now = new Date().toISOString();

  const changedSomething = await runInTransaction(db, async (tx) => {
    const current = await getDestinationById(tx, id);
    if (current === null) {
      throw new ValidationError('Destination not found');
    }
    const { changed, snapshot } = diffFields(current, patch);
    if (Object.keys(changed).length === 0) {
      return false;
    }
    await upsertDestination(tx, { ...current, ...changed, updated_at: now });
    await enqueue(tx, {
      entity: 'destinations',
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

export async function deleteDestination(db: SQLiteDatabase, id: string): Promise<void> {
  const now = new Date().toISOString();
  const deleted = await runInTransaction(db, async (tx) => {
    const destination = await getDestinationById(tx, id);
    if (destination === null) {
      return false;
    }
    // Days pointing at the destination are detached (an edit the user can see), not left dangling.
    const days = await getDaysByTripId(tx, destination.trip_id);
    for (const day of days.filter((d) => d.destination_id === id)) {
      await upsertTripDay(tx, { ...day, destination_id: null, updated_at: now });
      await enqueue(tx, {
        entity: 'trip_days',
        entityId: day.id,
        op: 'update',
        patch: { destination_id: null },
        baseVersion: day.version,
        baseSnapshot: { destination_id: id },
        now,
      });
    }
    await softDeleteDestination(tx, id, now);
    await enqueue(tx, {
      entity: 'destinations',
      entityId: id,
      op: 'delete',
      patch: {},
      baseVersion: destination.version,
      baseSnapshot: {},
      now,
    });
    return true;
  });
  if (deleted) {
    emitLocalWrite();
  }
}
