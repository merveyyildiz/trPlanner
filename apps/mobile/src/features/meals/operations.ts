import type { SQLiteDatabase } from 'expo-sqlite';
import { MealDetailsCreatePatch, MealDetailsUpdatePatch, type MealType } from '@trplanner/shared';

import { emitLocalWrite } from '@/features/data/data-events';
import { runInTransaction } from '@/features/data/write-queue';
import {
  deleteItem,
  insertItemWithin,
  updateItemWithin,
  type CreateItemInput,
  type UpdateItemInput,
} from '@/features/itinerary/operations';
import { getItemById } from '@/features/itinerary/repository';
import type { ItineraryItem } from '@/features/itinerary/types';
import {
  diffFields,
  enqueue,
  parseOrThrow,
  ValidationError,
} from '@/features/trips/mutation-helpers';

import { getActiveMealDetail, upsertMealDetail } from './repository';
import type { MealDetail } from './types';

export { ValidationError };

// Create = the itinerary item (kind `meal`; reservation time, cost, booking and location live on
// the ITEM) + its 1:1 detail row, in ONE local transaction with two outbox entries, item first
// (ADR 0018). Edits write both in one transaction too.

export const MEAL_MESSAGES = {
  notMeal: 'Bu öğe bir yeme & içme kaydı değil.',
  detailRetired: 'Öğün ayrıntıları bu cihazda artık yok; yalnızca öğenin kendisi kaydedildi.',
} as const;

export interface MealDetailInput {
  mealType?: MealType | null;
  partySize?: number | null;
  website?: string | null;
}

export type CreateMealInput = Omit<CreateItemInput, 'kind'> & MealDetailInput;

/** The item fields are the generic ones; the kind is always `meal` here. */
export type UpdateMealInput = Omit<UpdateItemInput, 'kind'> & MealDetailInput;

export interface UpdateMealResult {
  /** The detail row is tombstoned: item fields were saved, detail fields were not. */
  detailRetired: boolean;
}

type DetailFields = Pick<MealDetail, 'meal_type' | 'party_size' | 'website'>;

/** Only the keys the caller actually set (undefined = unchanged), in wire (snake_case) names. */
function detailPatch(input: MealDetailInput): Partial<DetailFields> {
  const out: Partial<DetailFields> = {};
  if (input.mealType !== undefined) out.meal_type = input.mealType;
  if (input.partySize !== undefined) out.party_size = input.partySize;
  if (input.website !== undefined) out.website = input.website;
  return out;
}

const DETAIL_KEYS: ReadonlySet<string> = new Set(['mealType', 'partySize', 'website']);

function withoutDetailFields(input: UpdateMealInput): Omit<UpdateItemInput, 'kind'> {
  return Object.fromEntries(Object.entries(input).filter(([key]) => !DETAIL_KEYS.has(key))) as Omit<
    UpdateItemInput,
    'kind'
  >;
}

export async function createMeal(db: SQLiteDatabase, input: CreateMealInput): Promise<string> {
  const now = new Date().toISOString();
  const id = await runInTransaction(db, async (tx) => {
    const itemId = await insertItemWithin(tx, { ...input, kind: 'meal' }, now);
    const patch = parseOrThrow(MealDetailsCreatePatch, {
      trip_id: input.tripId,
      meal_type: input.mealType ?? null,
      party_size: input.partySize ?? null,
      website: input.website ?? null,
    });
    await upsertMealDetail(tx, {
      id: itemId,
      ...patch,
      version: 0,
      server_seq: 0,
      created_at: now,
      updated_at: now,
      deleted_at: null,
    });
    await enqueue(tx, {
      entity: 'meal_details',
      entityId: itemId,
      op: 'create',
      patch,
      baseVersion: 0,
      baseSnapshot: {},
      now,
    });
    return itemId;
  });
  emitLocalWrite();
  return id;
}

/**
 * Edits the meal item and/or its detail in one transaction. An item that is not (yet) a meal is
 * converted to one; a transport item is refused. A meal item with no detail row (made before 7b,
 * or switched to meal) gets one as soon as a detail field is set.
 */
export async function updateMeal(
  db: SQLiteDatabase,
  itemId: string,
  input: UpdateMealInput,
): Promise<UpdateMealResult> {
  const now = new Date().toISOString();
  let detailRetired = false;
  const changedSomething = await runInTransaction(db, async (tx) => {
    const item = await getItemById(tx, itemId);
    if (item === null || item.kind === 'transport') {
      throw new ValidationError(MEAL_MESSAGES.notMeal);
    }
    const itemWritten = await updateItemWithin(
      tx,
      itemId,
      { ...withoutDetailFields(input), kind: 'meal' },
      now,
    );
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
  input: MealDetailInput,
  now: string,
): Promise<{ written: boolean; retired: boolean }> {
  const wanted = detailPatch(input);
  const current = await getActiveMealDetail(tx, item.id);
  if (current === null) {
    const anyRow = await tx.getFirstAsync<{ id: string }>(
      'SELECT id FROM meal_details WHERE id = ?',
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
    const patch = parseOrThrow(MealDetailsCreatePatch, { trip_id: item.trip_id, ...wanted });
    await upsertMealDetail(tx, {
      id: item.id,
      ...patch,
      version: 0,
      server_seq: 0,
      created_at: now,
      updated_at: now,
      deleted_at: null,
    });
    await enqueue(tx, {
      entity: 'meal_details',
      entityId: item.id,
      op: 'create',
      patch,
      baseVersion: 0,
      baseSnapshot: {},
      now,
    });
    return { written: true, retired: false };
  }
  const parsed = parseOrThrow(MealDetailsUpdatePatch, wanted);
  const { changed, snapshot } = diffFields(current, parsed);
  if (Object.keys(changed).length === 0) {
    return { written: false, retired: false };
  }
  await upsertMealDetail(tx, { ...current, ...changed, updated_at: now });
  await enqueue(tx, {
    entity: 'meal_details',
    entityId: item.id,
    op: 'update',
    patch: changed,
    baseVersion: current.version,
    baseSnapshot: snapshot,
    now,
  });
  return { written: true, retired: false };
}

/** Deletes the meal item; its detail is hidden in the same transaction (deleteItem). */
export function deleteMeal(
  db: SQLiteDatabase,
  itemId: string,
  options: { keepExpenses?: boolean; keepDocuments?: boolean } = {},
): Promise<void> {
  return deleteItem(db, itemId, options);
}
