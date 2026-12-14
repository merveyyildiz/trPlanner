import type { SQLiteDatabase } from 'expo-sqlite';
import { randomUUID } from 'expo-crypto';
import {
  ItineraryItemCreatePatch,
  TransportCreatePatch,
  TransportUpdatePatch,
  type TransportMode,
} from '@trplanner/shared';

import { emitLocalWrite } from '@/features/data/data-events';
import { runInTransaction } from '@/features/data/write-queue';
import { getItemById, getItemsByDayId, upsertItem } from '@/features/itinerary/repository';
import { deleteItem, placementKey, writeItemChange } from '@/features/itinerary/operations';
import type { ItineraryItem } from '@/features/itinerary/types';
import {
  diffFields,
  enqueue,
  parseOrThrow,
  ValidationError,
} from '@/features/trips/mutation-helpers';
import { getDayByTripAndDate, getTripById, getTripDayById } from '@/features/trips/trip-repository';
import type { TripDay } from '@/features/trips/trip-types';

import {
  ARRIVAL_BEFORE_DEPARTURE_MESSAGE,
  arrivalLocalFor,
  arrivesBeforeDeparture,
  dayOffsetBetween,
} from './arrival';
import { getActiveTransport, getLiveTransportRow, upsertTransport } from './repository';
import type { TransportDetail } from './types';

export { ValidationError };

// Create = the itinerary item (kind `transport`, departure = start_*, arrival = end_*, each with
// its own zone) + its 1:1 detail row, in ONE local transaction with two outbox entries, item first
// (ADR 0016/0018). Departure and arrival times live on the ITEM only.

export const TRANSPORT_MESSAGES = {
  arrivalBeforeDeparture: ARRIVAL_BEFORE_DEPARTURE_MESSAGE,
  noDayForDate: 'Bu tarih için gezide bir gün yok.',
  arrivalNeedsDeparture: 'Kalkış saati olmadan varış saati girilemez.',
  badTime: 'Saat 00:00–23:59 arasında olmalı.',
  notTransport: 'Bu öğe bir ulaşım kaydı değil.',
  detailRetired: 'Ulaşım ayrıntıları bu cihazda artık yok; yalnızca saat ve başlık kaydedildi.',
} as const;

export interface UpdateTransportResult {
  /** The detail row is tombstoned: item fields were saved, detail fields were not. */
  detailRetired: boolean;
}

const MODE_TITLE: Record<TransportMode, string> = {
  flight: 'Uçak',
  train: 'Tren',
  bus: 'Otobüs',
  ferry: 'Feribot',
  car: 'Araba',
  other: 'Ulaşım',
};

/** `Uçak · IST → BUD`, falling back to names, then to the mode alone. */
export function defaultTransportTitle(
  mode: TransportMode,
  route: {
    fromName?: string | null;
    toName?: string | null;
    fromCode?: string | null;
    toCode?: string | null;
  },
): string {
  const from = route.fromCode ?? route.fromName ?? null;
  const to = route.toCode ?? route.toName ?? null;
  return from !== null && to !== null ? `${MODE_TITLE[mode]} · ${from} → ${to}` : MODE_TITLE[mode];
}

export interface TransportDetailInput {
  mode: TransportMode;
  carrier?: string | null;
  number?: string | null;
  fromName?: string | null;
  toName?: string | null;
  fromCode?: string | null;
  toCode?: string | null;
  terminal?: string | null;
  gate?: string | null;
  platform?: string | null;
  coach?: string | null;
  seat?: string | null;
  travelClass?: string | null;
}

export interface CreateTransportInput extends TransportDetailInput {
  tripId: string;
  /** Blank/absent: derived from the mode and route. */
  title?: string | null;
  description?: string | null;
  /** `YYYY-MM-DD`; the item goes on this trip day. */
  departureDate: string;
  /** `HH:mm`; null = time not known yet. */
  departureTime?: string | null;
  /** IANA zone of the departure place; default = the departure day's zone. */
  departureTz?: string | null;
  /** Arrival date relative to the departure date: -1, 0 (same day), 1 or 2. Default 0. */
  arrivalOffset?: number;
  arrivalTime?: string | null;
  /** IANA zone of the arrival place; default = the departure zone. */
  arrivalTz?: string | null;
  bookingRef?: string | null;
  bookingUrl?: string | null;
  costMinor?: number | null;
  costCurrency?: string | null;
}

export type UpdateTransportInput = Partial<
  Omit<CreateTransportInput, 'tripId' | 'mode'> & TransportDetailInput
>;

const TIME = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

function assertTime(time: string | null | undefined): void {
  if (time !== null && time !== undefined && !TIME.test(time)) {
    throw new ValidationError(TRANSPORT_MESSAGES.badTime);
  }
}

interface ResolvedTimes {
  start_local: string | null;
  start_tz: string | null;
  end_local: string | null;
  end_tz: string | null;
}

function resolveTimes(args: {
  date: string;
  departureTime: string | null;
  departureTz: string;
  offset: number;
  arrivalTime: string | null;
  arrivalTz: string;
}): ResolvedTimes {
  assertTime(args.departureTime);
  assertTime(args.arrivalTime);
  if (args.departureTime === null) {
    if (args.arrivalTime !== null) {
      throw new ValidationError(TRANSPORT_MESSAGES.arrivalNeedsDeparture);
    }
    return { start_local: null, start_tz: null, end_local: null, end_tz: null };
  }
  const start = `${args.date}T${args.departureTime}`;
  if (args.arrivalTime === null) {
    return { start_local: start, start_tz: args.departureTz, end_local: null, end_tz: null };
  }
  const end = arrivalLocalFor(args.date, args.offset, args.arrivalTime);
  // Instants, not wall clocks: a westbound arrival may read earlier locally and still be later.
  if (arrivesBeforeDeparture(start, args.departureTz, end, args.arrivalTz)) {
    throw new ValidationError(TRANSPORT_MESSAGES.arrivalBeforeDeparture);
  }
  return { start_local: start, start_tz: args.departureTz, end_local: end, end_tz: args.arrivalTz };
}

async function requireDayFor(tx: SQLiteDatabase, tripId: string, date: string): Promise<TripDay> {
  const day = await getDayByTripAndDate(tx, tripId, date);
  if (day === null) {
    throw new ValidationError(TRANSPORT_MESSAGES.noDayForDate);
  }
  return day;
}

type DetailFields = Omit<
  TransportDetail,
  'id' | 'trip_id' | 'version' | 'server_seq' | 'created_at' | 'updated_at' | 'deleted_at'
>;

/** Only the keys the caller actually set (undefined = unchanged), in wire (snake_case) names. */
function detailPatch(input: Partial<TransportDetailInput>): Partial<DetailFields> {
  const map: [keyof TransportDetailInput, keyof DetailFields][] = [
    ['mode', 'mode'],
    ['carrier', 'carrier'],
    ['number', 'number'],
    ['fromName', 'from_name'],
    ['toName', 'to_name'],
    ['fromCode', 'from_code'],
    ['toCode', 'to_code'],
    ['terminal', 'terminal'],
    ['gate', 'gate'],
    ['platform', 'platform'],
    ['coach', 'coach'],
    ['seat', 'seat'],
    ['travelClass', 'travel_class'],
  ];
  const out: Record<string, unknown> = {};
  for (const [from, to] of map) {
    if (input[from] !== undefined) {
      out[to] = input[from];
    }
  }
  return out as Partial<DetailFields>;
}

export async function createTransport(
  db: SQLiteDatabase,
  input: CreateTransportInput,
): Promise<string> {
  const now = new Date().toISOString();
  const id = await runInTransaction(db, async (tx) => {
    if ((await getTripById(tx, input.tripId)) === null) {
      throw new ValidationError('Trip not found');
    }
    const day = await requireDayFor(tx, input.tripId, input.departureDate);
    const departureTz = input.departureTz ?? day.timezone;
    const times = resolveTimes({
      date: input.departureDate,
      departureTime: input.departureTime ?? null,
      departureTz,
      offset: input.arrivalOffset ?? 0,
      arrivalTime: input.arrivalTime ?? null,
      arrivalTz: input.arrivalTz ?? departureTz,
    });
    const title = input.title?.trim();
    const siblings = await getItemsByDayId(tx, day.id);
    const itemPatch = parseOrThrow(ItineraryItemCreatePatch, {
      trip_id: input.tripId,
      day_id: day.id,
      kind: 'transport',
      title: title !== undefined && title !== '' ? title : defaultTransportTitle(input.mode, input),
      description: input.description ?? null,
      ...times,
      duration_minutes: null,
      location_text: null,
      cost_minor: input.costMinor ?? null,
      cost_currency: input.costCurrency ?? null,
      booking_ref: input.bookingRef ?? null,
      booking_url: input.bookingUrl ?? null,
      sort_key: placementKey(siblings, times),
    });
    const detailPatchValue = parseOrThrow(TransportCreatePatch, {
      trip_id: input.tripId,
      ...detailPatch(input),
    });

    const itemId = randomUUID();
    const base = { version: 0, server_seq: 0, created_at: now, updated_at: now, deleted_at: null };
    await upsertItem(tx, { id: itemId, ...itemPatch, ...base });
    await enqueue(tx, {
      entity: 'itinerary_items',
      entityId: itemId,
      op: 'create',
      patch: itemPatch,
      baseVersion: 0,
      baseSnapshot: {},
      now,
    });
    await upsertTransport(tx, { id: itemId, ...detailPatchValue, ...base });
    await enqueue(tx, {
      entity: 'transport',
      entityId: itemId,
      op: 'create',
      patch: detailPatchValue,
      baseVersion: 0,
      baseSnapshot: {},
      now,
    });
    return itemId;
  });
  emitLocalWrite();
  return id;
}

function timeOfLocal(local: string | null): string | null {
  return local === null ? null : local.slice(11, 16);
}

/**
 * Edits the transport item and/or its detail in one transaction. Editing the departure date moves
 * the item to that day (only its own sort_key is rewritten, by the placement rule); a date with no
 * trip day is a ValidationError. The arrival keeps its offset from the departure unless set.
 * A legacy transport item with no detail row gets one created.
 */
export async function updateTransport(
  db: SQLiteDatabase,
  itemId: string,
  input: UpdateTransportInput,
): Promise<UpdateTransportResult> {
  const now = new Date().toISOString();
  let detailRetired = false;
  const changedSomething = await runInTransaction(db, async (tx) => {
    const item = await getItemById(tx, itemId);
    if (item === null || item.kind !== 'transport') {
      throw new ValidationError(TRANSPORT_MESSAGES.notTransport);
    }
    const homeDay = item.day_id === null ? null : await getTripDayById(tx, item.day_id);
    const currentDate = item.start_local?.slice(0, 10) ?? homeDay?.date ?? null;
    const date = input.departureDate ?? currentDate;
    if (date === null) {
      throw new ValidationError(TRANSPORT_MESSAGES.noDayForDate);
    }
    const day = date === homeDay?.date ? homeDay : await requireDayFor(tx, item.trip_id, date);

    const departureTz = input.departureTz ?? item.start_tz ?? day.timezone;
    const currentOffset =
      item.end_local !== null && currentDate !== null
        ? dayOffsetBetween(currentDate, item.end_local.slice(0, 10))
        : 0;
    const times = resolveTimes({
      date,
      departureTime:
        input.departureTime !== undefined ? input.departureTime : timeOfLocal(item.start_local),
      departureTz,
      offset: input.arrivalOffset ?? currentOffset,
      arrivalTime:
        input.arrivalTime !== undefined ? input.arrivalTime : timeOfLocal(item.end_local),
      arrivalTz: input.arrivalTz ?? item.end_tz ?? departureTz,
    });

    const next: ItineraryItem = { ...item, ...times };
    if (input.title !== undefined) {
      const title = input.title?.trim() ?? '';
      next.title = title === '' ? item.title : title;
    }
    if (input.description !== undefined) next.description = input.description;
    if (input.bookingRef !== undefined) next.booking_ref = input.bookingRef;
    if (input.bookingUrl !== undefined) next.booking_url = input.bookingUrl;
    if (input.costMinor !== undefined || input.costCurrency !== undefined) {
      next.cost_minor = input.costMinor !== undefined ? input.costMinor : item.cost_minor;
      next.cost_currency =
        input.costCurrency !== undefined ? input.costCurrency : item.cost_currency;
    }
    if (day.id !== item.day_id) {
      const siblings = (await getItemsByDayId(tx, day.id)).filter((row) => row.id !== itemId);
      next.day_id = day.id;
      next.sort_key = placementKey(siblings, times);
    }
    const itemWritten = await writeItemChange(tx, item, next, now);

    const detail = await writeDetailChange(tx, item, input, now);
    detailRetired = detail.retired;
    return itemWritten || detail.written;
  });
  if (changedSomething) {
    emitLocalWrite();
  }
  return { detailRetired };
}

async function writeDetailChange(
  tx: SQLiteDatabase,
  item: ItineraryItem,
  input: UpdateTransportInput,
  now: string,
): Promise<{ written: boolean; retired: boolean }> {
  const wanted = detailPatch(input);
  const current = await getActiveTransport(tx, item.id);
  if (current === null) {
    if ((await getLiveTransportRow(tx, item.id)) !== null) {
      return { written: false, retired: false };
    }
    const anyRow = await tx.getFirstAsync<{ id: string }>(
      'SELECT id FROM transport WHERE id = ?',
      item.id,
    );
    if (anyRow !== null) {
      // A tombstoned detail cannot be revived (the server answers `conflict` to any update), but
      // the item must stay editable: the item fields are saved and the caller shows a notice.
      return { written: false, retired: Object.keys(wanted).length > 0 };
    }
    if (Object.keys(wanted).length === 0) {
      return { written: false, retired: false };
    }
    const patch = parseOrThrow(TransportCreatePatch, {
      trip_id: item.trip_id,
      ...wanted,
      mode: wanted.mode ?? 'other',
    });
    await upsertTransport(tx, {
      id: item.id,
      ...patch,
      version: 0,
      server_seq: 0,
      created_at: now,
      updated_at: now,
      deleted_at: null,
    });
    await enqueue(tx, {
      entity: 'transport',
      entityId: item.id,
      op: 'create',
      patch,
      baseVersion: 0,
      baseSnapshot: {},
      now,
    });
    return { written: true, retired: false };
  }
  const parsed = parseOrThrow(TransportUpdatePatch, wanted);
  const { changed, snapshot } = diffFields(current, parsed);
  if (Object.keys(changed).length === 0) {
    return { written: false, retired: false };
  }
  await upsertTransport(tx, { ...current, ...changed, updated_at: now });
  await enqueue(tx, {
    entity: 'transport',
    entityId: item.id,
    op: 'update',
    patch: changed,
    baseVersion: current.version,
    baseSnapshot: snapshot,
    now,
  });
  return { written: true, retired: false };
}

/** Deletes the transport item; its detail is tombstoned in the same transaction (deleteItem). */
export function deleteTransport(
  db: SQLiteDatabase,
  itemId: string,
  options: { keepExpenses?: boolean; keepDocuments?: boolean } = {},
): Promise<void> {
  return deleteItem(db, itemId, options);
}
