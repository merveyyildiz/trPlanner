import type { SQLiteDatabase } from 'expo-sqlite';
import { randomUUID } from 'expo-crypto';
import {
  ItineraryItemCreatePatch,
  ItineraryItemUpdatePatch,
  itemCostIssue,
  itemTimingIssue,
  moveItemTimes,
  placementKeyForTimed,
  sortKeyAfter,
  sortKeyBetween,
  type IanaZone,
  type IsoDate,
  type IsoInstant,
  type ItemKind,
  type LocalDateTime,
} from '@trplanner/shared';
import { fromInstant, toInstant } from '@trplanner/shared/time';

import { emitLocalWrite } from '@/features/data/data-events';
import { runInTransaction } from '@/features/data/write-queue';
import { enqueue, parseOrThrow, ValidationError } from '@/features/trips/mutation-helpers';
import { getTripById, getTripDayById } from '@/features/trips/trip-repository';
import { tombstoneMealDetail } from '@/features/meals/cascade';
import { deleteDocumentsOfTarget, unlinkDocumentsOfTarget } from '@/features/documents/operations';
import { dropQueuedExpenseWrites } from '@/features/expenses/cascade';
import { unlinkExpensesOfTarget } from '@/features/expenses/operations';
import { dropQueuedNoteWrites } from '@/features/notes/cascade';
import { dropQueuedReminderWrites } from '@/features/reminders/cascade';
import { tombstoneTransportDetail } from '@/features/transport/cascade';

import {
  getIdeasByTripId,
  getItemById,
  getItemsByDayId,
  softDeleteItem,
  upsertItem,
} from './repository';
import type { ItineraryItem } from './types';

// Every function is one SQLite transaction: row change + outbox entry. Only the edited item's own
// row is ever written; no other item's sort_key is touched (AGENTS rule 2).

export { ValidationError };

type Tx = SQLiteDatabase;

// Fields grouped the way the server validates them: members of a group travel together in a patch.
const PAIRS: readonly (readonly (keyof ItineraryItem)[])[] = [
  ['start_local', 'start_tz'],
  ['end_local', 'end_tz'],
  ['cost_minor', 'cost_currency'],
];

const EDITABLE_FIELDS = [
  'day_id',
  'kind',
  'title',
  'description',
  'start_local',
  'start_tz',
  'end_local',
  'end_tz',
  'duration_minutes',
  'location_text',
  'cost_minor',
  'cost_currency',
  'booking_ref',
  'booking_url',
  'sort_key',
] as const satisfies readonly (keyof ItineraryItem)[];

export interface CreateItemInput {
  tripId: string;
  /** null creates an idea (Fikirler). */
  dayId: string | null;
  kind: ItemKind;
  title: string;
  description?: string | null;
  /** Wall-clock `YYYY-MM-DDTHH:mm` in the day's zone (the trip's zone for ideas). */
  startLocal?: string | null;
  endLocal?: string | null;
  durationMinutes?: number | null;
  locationText?: string | null;
  costMinor?: number | null;
  costCurrency?: string | null;
  bookingRef?: string | null;
  bookingUrl?: string | null;
}

// Items never ask for a zone: they use their day's (ADR 0013); an idea uses the trip's.
async function zoneFor(tx: Tx, tripId: string, dayId: string | null): Promise<string> {
  if (dayId !== null) {
    const day = await getTripDayById(tx, dayId);
    if (day === null || day.trip_id !== tripId) {
      throw new ValidationError('Day not found');
    }
    return day.timezone;
  }
  const trip = await getTripById(tx, tripId);
  if (trip === null) {
    throw new ValidationError('Trip not found');
  }
  return trip.primary_timezone;
}

function siblingsOf(tx: Tx, tripId: string, dayId: string | null): Promise<ItineraryItem[]> {
  return dayId === null ? getIdeasByTripId(tx, tripId) : getItemsByDayId(tx, dayId);
}

/**
 * The day an item really lives on: null for ideas AND for items whose day was deleted (a pulled
 * tombstone). The reads show those as ideas, so every operation must treat them the same way.
 */
async function homeDayId(tx: Tx, item: ItineraryItem): Promise<string | null> {
  if (item.day_id === null) {
    return null;
  }
  return (await getTripDayById(tx, item.day_id)) === null ? null : item.day_id;
}

/** Where an item with these times goes among `siblings`: timed after its chronological peer. */
export function placementKey(
  siblings: readonly ItineraryItem[],
  times: { start_local: string | null; start_tz: string | null },
): string {
  return times.start_local !== null && times.start_tz !== null
    ? placementKeyForTimed(siblings, { local: times.start_local, tz: times.start_tz })
    : sortKeyAfter(siblings.at(-1)?.sort_key ?? null);
}

/** The create steps inside the caller's transaction (meals add their detail row to it). */
export async function insertItemWithin(
  tx: Tx,
  input: CreateItemInput,
  now: string,
): Promise<string> {
  const id = randomUUID();
  const zone = await zoneFor(tx, input.tripId, input.dayId);
  const startLocal = input.startLocal ?? null;
  const endLocal = input.endLocal ?? null;
  const times = {
    start_local: startLocal,
    start_tz: startLocal === null ? null : zone,
    end_local: endLocal,
    end_tz: endLocal === null ? null : zone,
  };
  const siblings = await siblingsOf(tx, input.tripId, input.dayId);
  const patch = parseOrThrow(ItineraryItemCreatePatch, {
    trip_id: input.tripId,
    day_id: input.dayId,
    kind: input.kind,
    title: input.title,
    description: input.description ?? null,
    ...times,
    duration_minutes: input.durationMinutes ?? null,
    location_text: input.locationText ?? null,
    cost_minor: input.costMinor ?? null,
    cost_currency: input.costCurrency ?? null,
    booking_ref: input.bookingRef ?? null,
    booking_url: input.bookingUrl ?? null,
    sort_key: placementKey(siblings, times),
  });
  await upsertItem(tx, {
    id,
    ...patch,
    version: 0,
    server_seq: 0,
    created_at: now,
    updated_at: now,
    deleted_at: null,
  });
  await enqueue(tx, {
    entity: 'itinerary_items',
    entityId: id,
    op: 'create',
    patch,
    baseVersion: 0,
    baseSnapshot: {},
    now,
  });
  return id;
}

export async function createItem(db: SQLiteDatabase, input: CreateItemInput): Promise<string> {
  const now = new Date().toISOString();
  const id = await runInTransaction(db, (tx) => insertItemWithin(tx, input, now));
  emitLocalWrite();
  return id;
}

/**
 * Writes `next` over `current` as one update mutation. Pairs (time+zone, cost+currency) are sent
 * whole when either half changed, as the server requires. Returns false if nothing changed.
 */
export async function writeItemChange(
  tx: Tx,
  current: ItineraryItem,
  next: ItineraryItem,
  now: string,
): Promise<boolean> {
  const changed: Record<string, unknown> = {};
  const snapshot: Record<string, unknown> = {};
  const mark = (field: keyof ItineraryItem): void => {
    changed[field] = next[field];
    snapshot[field] = current[field];
  };
  for (const field of EDITABLE_FIELDS) {
    if (current[field] !== next[field]) {
      mark(field);
    }
  }
  for (const pair of PAIRS) {
    if (pair.some((field) => field in changed)) {
      pair.forEach(mark);
    }
  }
  if (Object.keys(changed).length === 0) {
    return false;
  }

  const timing = itemTimingIssue(next);
  if (timing !== null) {
    throw new ValidationError(timing);
  }
  const cost = itemCostIssue(next);
  if (cost !== null) {
    throw new ValidationError(cost);
  }
  const parsed = parseOrThrow(ItineraryItemUpdatePatch, changed);
  // The schema normalises the URL scheme; store and send that form so it matches the server's copy.
  let stored = next;
  if (typeof parsed.booking_url === 'string' && parsed.booking_url !== changed.booking_url) {
    changed.booking_url = parsed.booking_url;
    stored = { ...next, booking_url: parsed.booking_url };
  }

  await upsertItem(tx, { ...stored, updated_at: now });
  await enqueue(tx, {
    entity: 'itinerary_items',
    entityId: current.id,
    op: 'update',
    patch: changed,
    baseVersion: current.version,
    baseSnapshot: snapshot,
    now,
  });
  return true;
}

async function requireItem(tx: Tx, id: string): Promise<ItineraryItem> {
  const item = await getItemById(tx, id);
  if (item === null) {
    throw new ValidationError('Item not found');
  }
  return item;
}

export interface UpdateItemInput {
  kind?: ItemKind;
  title?: string;
  description?: string | null;
  /** Wall-clock `YYYY-MM-DDTHH:mm`; null clears. The zone stays the item's own, else the day's. */
  startLocal?: string | null;
  endLocal?: string | null;
  durationMinutes?: number | null;
  locationText?: string | null;
  costMinor?: number | null;
  costCurrency?: string | null;
  bookingRef?: string | null;
  bookingUrl?: string | null;
}

/** Edits fields in place. The item keeps its position: time edits never reorder (use placeItemByTime). */
export async function updateItem(
  db: SQLiteDatabase,
  id: string,
  input: UpdateItemInput,
): Promise<void> {
  const now = new Date().toISOString();
  const changed = await runInTransaction(db, (tx) => updateItemWithin(tx, id, input, now));
  if (changed) {
    emitLocalWrite();
  }
}

/** The update steps inside the caller's transaction (meals edit the detail row in the same one). */
export async function updateItemWithin(
  tx: Tx,
  id: string,
  input: UpdateItemInput,
  now: string,
): Promise<boolean> {
  const current = await requireItem(tx, id);
  const next: ItineraryItem = { ...current };
  const set = <K extends keyof ItineraryItem>(
    key: K,
    value: ItineraryItem[K] | undefined,
  ): void => {
    if (value !== undefined) {
      next[key] = value;
    }
  };
  set('kind', input.kind);
  set('title', input.title?.trim());
  set('description', input.description);
  set('duration_minutes', input.durationMinutes);
  set('location_text', input.locationText);
  set('cost_minor', input.costMinor);
  set('cost_currency', input.costCurrency);
  set('booking_ref', input.bookingRef);
  set('booking_url', input.bookingUrl);

  if (input.startLocal !== undefined || input.endLocal !== undefined) {
    const zone = await zoneFor(tx, current.trip_id, await homeDayId(tx, current));
    if (input.startLocal !== undefined) {
      next.start_local = input.startLocal;
      next.start_tz = input.startLocal === null ? null : (current.start_tz ?? zone);
      if (input.startLocal === null) {
        // An end without a start is invalid, so clearing the start clears the end too.
        next.end_local = null;
        next.end_tz = null;
      }
    }
    if (input.endLocal !== undefined && next.start_local !== null) {
      next.end_local = input.endLocal;
      next.end_tz = input.endLocal === null ? null : (current.end_tz ?? zone);
    }
  }
  // A kind change away from transport leaves the detail untouched on purpose: the ACTIVE join
  // hides it while the item is not a transport, and a conflicted kind change must never have
  // destroyed it. Switching back to transport shows it again.
  return writeItemChange(tx, current, next, now);
}

/** Removes start and end (duration is kept) without changing the item's position. */
export async function clearItemTime(db: SQLiteDatabase, id: string): Promise<void> {
  const now = new Date().toISOString();
  const changed = await runInTransaction(db, async (tx) => {
    const current = await requireItem(tx, id);
    return writeItemChange(
      tx,
      current,
      { ...current, start_local: null, start_tz: null, end_local: null, end_tz: null },
      now,
    );
  });
  if (changed) {
    emitLocalWrite();
  }
}

/**
 * `keepExpenses` unlinks the item's expenses first, in the same transaction, so they survive the
 * delete (dialog choice "harcamaları koru"); `keepDocuments` does the same for documents. Otherwise they are hidden with the item and the server
 * cascades the delete to them.
 */
export async function deleteItem(
  db: SQLiteDatabase,
  id: string,
  options: { keepExpenses?: boolean; keepDocuments?: boolean } = {},
): Promise<void> {
  const now = new Date().toISOString();
  const deleted = await runInTransaction(db, async (tx) => {
    const item = await getItemById(tx, id);
    if (item === null) {
      return false;
    }
    // Local-only: the server cascades the item delete to its detail and notes (see cascade.ts).
    await tombstoneTransportDetail(tx, id, now);
    await tombstoneMealDetail(tx, id, now);
    // Notes on the item are hidden by their live-parent join; only never-sent ones are dropped.
    if (options.keepExpenses === true) {
      await unlinkExpensesOfTarget(tx, { kind: 'item', itemId: id }, item.title, now);
    }
    // Documents are local-only: without this they are hidden with the item and swept (ADR 0024).
    if (options.keepDocuments === true) {
      await unlinkDocumentsOfTarget(tx, { kind: 'item', itemId: id });
    } else {
      await deleteDocumentsOfTarget(tx, { kind: 'item', itemId: id }, now);
    }
    if (item.version === 0) {
      await dropQueuedNoteWrites(tx, { itemId: id }, now);
      await dropQueuedReminderWrites(tx, { itemId: id }, now);
      if (options.keepExpenses !== true) {
        await dropQueuedExpenseWrites(tx, { itemId: id }, now);
      }
    }
    await softDeleteItem(tx, id, now);
    await enqueue(tx, {
      entity: 'itinerary_items',
      entityId: id,
      op: 'delete',
      patch: {},
      baseVersion: item.version,
      baseSnapshot: {},
      now,
    });
    return true;
  });
  if (deleted) {
    emitLocalWrite();
  }
}

/** Neighbours in the new order: the row that will sit right before / right after the item. */
export interface DropNeighbours {
  afterItemId: string | null;
  beforeItemId: string | null;
}

async function neighbourKey(tx: Tx, id: string | null): Promise<string | null> {
  if (id === null) {
    return null;
  }
  const row = await getItemById(tx, id);
  if (row === null) {
    throw new ValidationError('Neighbour not found');
  }
  return row.sort_key;
}

/**
 * The key bounds for a drop between two neighbours. Two offline devices can give different items
 * the same sort_key; neighbours that share a key cannot be separated by any key, so the upper
 * bound becomes the next DISTINCT key among `others` and the item lands after both of them.
 * Inverted neighbours (after > before) are a real error.
 */
function dropBounds(
  others: readonly ItineraryItem[],
  after: string | null,
  before: string | null,
): { after: string | null; before: string | null } {
  if (after === null || before === null) {
    return { after, before };
  }
  if (after > before) {
    throw new ValidationError('Invalid drop position');
  }
  if (after < before) {
    return { after, before };
  }
  let next: string | null = null;
  for (const row of others) {
    if (row.sort_key > after && (next === null || row.sort_key < next)) {
      next = row.sort_key;
    }
  }
  return { after, before: next };
}

/**
 * Drag-and-drop: writes only the moved item's sort_key (one row, one outbox entry). With
 * `clearTime` the item's times are removed in the SAME write ("Saati temizle" after a drop that
 * contradicts the clock), so the drop is atomic.
 */
export async function reorderItem(
  db: SQLiteDatabase,
  id: string,
  neighbours: DropNeighbours,
  options: { clearTime?: boolean } = {},
): Promise<void> {
  const now = new Date().toISOString();
  const changed = await runInTransaction(db, async (tx) => {
    const current = await requireItem(tx, id);
    if (neighbours.afterItemId === id || neighbours.beforeItemId === id) {
      throw new ValidationError('An item cannot be its own neighbour');
    }
    const rawAfter = await neighbourKey(tx, neighbours.afterItemId);
    const rawBefore = await neighbourKey(tx, neighbours.beforeItemId);
    const siblings = await siblingsOf(tx, current.trip_id, await homeDayId(tx, current));
    const { after, before } = dropBounds(
      siblings.filter((row) => row.id !== id),
      rawAfter,
      rawBefore,
    );
    const alreadyThere =
      (after === null || after < current.sort_key) &&
      (before === null || current.sort_key < before);
    const cleared = options.clearTime
      ? { start_local: null, start_tz: null, end_local: null, end_tz: null }
      : {};
    return writeItemChange(
      tx,
      current,
      {
        ...current,
        ...cleared,
        sort_key: alreadyThere ? current.sort_key : sortKeyBetween(after, before),
      },
      now,
    );
  });
  if (changed) {
    emitLocalWrite();
  }
}

/** What undo puts back: the day and all four time fields (zones included), together. */
export interface ItemPlacement {
  day_id: string | null;
  start_local: string | null;
  start_tz: string | null;
  end_local: string | null;
  end_tz: string | null;
}

/**
 * Undo of a move: restores day, both times AND both zones in one write (one outbox entry, pairs
 * together), and the old slot between `neighbours` when they still sit in that list; otherwise the
 * placement rule picks the slot. No other item is touched.
 */
export async function restoreItemPlacement(
  db: SQLiteDatabase,
  id: string,
  placement: ItemPlacement,
  neighbours: DropNeighbours,
): Promise<void> {
  const now = new Date().toISOString();
  const changed = await runInTransaction(db, async (tx) => {
    const current = await requireItem(tx, id);
    if (placement.day_id !== null) {
      const day = await getTripDayById(tx, placement.day_id);
      if (day === null || day.trip_id !== current.trip_id) {
        throw new ValidationError('Day not found');
      }
    }
    const siblings = (await siblingsOf(tx, current.trip_id, placement.day_id)).filter(
      (row) => row.id !== id,
    );
    const keyOf = (neighbourId: string | null): string | null | undefined =>
      neighbourId === null ? null : siblings.find((row) => row.id === neighbourId)?.sort_key;
    const after = keyOf(neighbours.afterItemId);
    const before = keyOf(neighbours.beforeItemId);

    let sortKey = placementKey(siblings, placement);
    const bothEdges = neighbours.afterItemId === null && neighbours.beforeItemId === null;
    // A neighbour that left the list (undefined) or inverted neighbours: fall back to the rule.
    const usable =
      after !== undefined &&
      before !== undefined &&
      (after === null || before === null || after <= before);
    if (usable && !bothEdges) {
      const bounds = dropBounds(siblings, after, before);
      sortKey = sortKeyBetween(bounds.after, bounds.before);
    }
    return writeItemChange(tx, current, { ...current, ...placement, sort_key: sortKey }, now);
  });
  if (changed) {
    emitLocalWrite();
  }
}

/** "Saate göre yerleştir": moves only this item next to its chronological peers. */
export async function placeItemByTime(db: SQLiteDatabase, id: string): Promise<void> {
  const now = new Date().toISOString();
  const changed = await runInTransaction(db, async (tx) => {
    const current = await requireItem(tx, id);
    const siblings = (await siblingsOf(tx, current.trip_id, await homeDayId(tx, current))).filter(
      (item) => item.id !== id,
    );
    return writeItemChange(
      tx,
      current,
      { ...current, sort_key: placementKey(siblings, current) },
      now,
    );
  });
  if (changed) {
    emitLocalWrite();
  }
}

export interface MoveResult {
  /** A wall-clock time fell into a DST gap and moved forward (ADR 0004); the UI should say so. */
  dstAdjusted: boolean;
}

type Times = Pick<ItineraryItem, 'start_local' | 'start_tz' | 'end_local' | 'end_tz'>;

/**
 * A move can land the end before the start (the two zones shift differently, or a DST gap moves
 * only one side). Then the original duration is kept (end = start + duration, in the end's zone)
 * instead of failing the move; `clamped` lets the caller show the existing "time moved" notice.
 */
function clampEnd(original: Times, moved: Times): { times: Times; clamped: boolean } {
  const times: Times = {
    start_local: moved.start_local,
    start_tz: moved.start_tz,
    end_local: moved.end_local,
    end_tz: moved.end_tz,
  };
  if (
    original.start_local === null ||
    original.start_tz === null ||
    original.end_local === null ||
    original.end_tz === null ||
    moved.start_local === null ||
    moved.start_tz === null ||
    moved.end_local === null ||
    moved.end_tz === null
  ) {
    return { times, clamped: false };
  }
  const ms = (local: string, tz: string): number =>
    Date.parse(toInstant(local as LocalDateTime, tz as IanaZone).instant);
  const start = ms(moved.start_local, moved.start_tz);
  if (ms(moved.end_local, moved.end_tz) >= start) {
    return { times, clamped: false };
  }
  const duration =
    ms(original.end_local, original.end_tz) - ms(original.start_local, original.start_tz);
  const end = fromInstant(
    new Date(start + Math.max(0, duration)).toISOString() as IsoInstant,
    moved.end_tz as IanaZone,
  );
  return { times: { ...times, end_local: end }, clamped: true };
}

/** Moves an item to another day: keeps HH:mm, rewrites the date, follows the day's zone (3a, 3b). */
export async function moveItemToDay(
  db: SQLiteDatabase,
  id: string,
  targetDayId: string,
): Promise<MoveResult> {
  const now = new Date().toISOString();
  const result = await runInTransaction(db, async (tx) => {
    const current = await requireItem(tx, id);
    if (current.day_id === targetDayId) {
      throw new ValidationError('Item is already on this day');
    }
    const target = await getTripDayById(tx, targetDayId);
    if (target === null || target.trip_id !== current.trip_id) {
      throw new ValidationError('Day not found');
    }
    // From ideas the source zone is unknown, so the trip's zone stands in for it (3c).
    const sourceTz = await zoneFor(tx, current.trip_id, await homeDayId(tx, current));
    const moved = moveItemTimes(current, sourceTz, {
      date: target.date as IsoDate,
      timezone: target.timezone as IanaZone,
    });
    const { times, clamped } = clampEnd(current, moved);
    const siblings = await getItemsByDayId(tx, targetDayId);
    await writeItemChange(
      tx,
      current,
      { ...current, ...times, day_id: targetDayId, sort_key: placementKey(siblings, times) },
      now,
    );
    return { dstAdjusted: moved.dstAdjusted || clamped };
  });
  emitLocalWrite();
  return result;
}

/** Unschedules an item: it goes to the end of Fikirler and keeps its times (3c). */
export async function moveItemToIdeas(db: SQLiteDatabase, id: string): Promise<void> {
  const now = new Date().toISOString();
  const changed = await runInTransaction(db, async (tx) => {
    const current = await requireItem(tx, id);
    if (current.day_id === null) {
      return false;
    }
    // An orphan (its day was deleted) already shows as an idea; this writes day_id null for real.
    const ideas = await getIdeasByTripId(tx, current.trip_id);
    return writeItemChange(
      tx,
      current,
      { ...current, day_id: null, sort_key: sortKeyAfter(ideas.at(-1)?.sort_key ?? null) },
      now,
    );
  });
  if (changed) {
    emitLocalWrite();
  }
}
