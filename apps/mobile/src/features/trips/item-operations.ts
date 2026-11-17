import type { SQLiteDatabase } from 'expo-sqlite';
import { randomUUID } from 'expo-crypto';
import { sortKeyAfter } from '@trplanner/shared';

import { emitLocalWrite } from '@/features/data/data-events';
import { runInTransaction } from '@/features/data/write-queue';

import {
  getItemById,
  getItemsByDayId,
  getTripDayById,
  softDeleteItem,
  upsertItem,
} from './trip-repository';
import type { Item, ItemKind } from './trip-types';

export class ValidationError extends Error {}

export interface CreateItemInput {
  tripId: string;
  dayId: string;
  kind: ItemKind;
  title: string;
  description?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  durationMinutes?: number | null;
  costAmount?: number | null;
  costCurrency?: string | null;
  locationName?: string | null;
  lat?: number | null;
  lng?: number | null;
  tags?: string[];
}

export async function createItem(db: SQLiteDatabase, input: CreateItemInput): Promise<string> {
  if (input.title.trim().length === 0) {
    throw new ValidationError('Başlık boş olamaz');
  }

  const id = randomUUID();
  const now = new Date().toISOString();

  await runInTransaction(db, async (tx) => {
    const day = await getTripDayById(tx, input.dayId);
    if (day === null) {
      throw new ValidationError('Day not found');
    }
    const siblings = await getItemsByDayId(tx, input.dayId);
    const sortKey = sortKeyAfter(siblings.at(-1)?.sort_key ?? null);

    const row: Item = {
      id,
      trip_id: input.tripId,
      day_id: input.dayId,
      kind: input.kind,
      title: input.title.trim(),
      description: input.description ?? null,
      start_time: input.startTime ?? null,
      end_time: input.endTime ?? null,
      duration_minutes: input.durationMinutes ?? null,
      cost_amount: input.costAmount ?? null,
      cost_currency: input.costCurrency ?? null,
      location_name: input.locationName ?? null,
      lat: input.lat ?? null,
      lng: input.lng ?? null,
      tags: input.tags ? JSON.stringify(input.tags) : null,
      sort_key: sortKey,
      version: 0,
      server_seq: 0,
      created_at: now,
      updated_at: now,
      deleted_at: null,
    };

    await upsertItem(tx, row);
    // Items are local-only until the backend adds an 'items' sync entity.
    // No outbox entry — writing one with an unknown entity would crash the sync push.
  });
  emitLocalWrite();
  return id;
}

export async function deleteItem(db: SQLiteDatabase, id: string): Promise<void> {
  const now = new Date().toISOString();
  const deleted = await runInTransaction(db, async (tx) => {
    const item = await getItemById(tx, id);
    if (item === null) {
      return false;
    }
    await softDeleteItem(tx, id, now);
    return true;
  });
  if (deleted) {
    emitLocalWrite();
  }
}
