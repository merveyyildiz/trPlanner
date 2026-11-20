import { randomUUID } from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';
import { SyncEntity, getSyncEntityMeta } from '@trplanner/shared';

import { softDeleteItem } from '@/features/itinerary/repository';
import { emitLocalWrite } from '@/features/data/data-events';
import { runInTransaction } from '@/features/data/write-queue';
import { coalesceOutboxEntry } from '@/features/trips/outbox-repository';
import {
  softDeleteDestination,
  softDeleteTrip,
  softDeleteTripDay,
  upsertWireRow,
} from '@/features/trips/trip-repository';
import type { ConflictEntry } from '@/features/trips/trip-types';

import { pairedFieldGroups } from './paired-fields';
import { getConflictsForEntity, removeConflictsForEntity } from './conflict-repository';
import { parseConflictValue } from './conflict-labels';

export type Resolution = 'mine' | 'theirs';

/**
 * Delete-vs-edit conflicts have no field; their single choice is stored under this key.
 * 'mine' keeps the user's side (restore with my edits / delete anyway), 'theirs' accepts the
 * other device's side (stay deleted / keep the updated record).
 */
export const RECORD_RESOLUTION_KEY = '__record__';

const TABLES: Record<SyncEntity, string> = {
  trips: 'trips',
  destinations: 'destinations',
  trip_days: 'trip_days',
  itinerary_items: 'itinerary_items',
};

// Columns accepted by each entity's create patch; a restored copy is built from exactly these.
const CREATE_FIELDS: Record<SyncEntity, readonly string[]> = {
  trips: ['name', 'start_date', 'end_date', 'primary_timezone', 'cover_url'],
  destinations: ['trip_id', 'name', 'country_code', 'timezone', 'lat', 'lng', 'sort_key'],
  trip_days: ['trip_id', 'date', 'timezone', 'title', 'destination_id'],
  itinerary_items: [
    'trip_id',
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
  ],
};

type Row = Record<string, unknown>;

async function readRow(db: SQLiteDatabase, entity: SyncEntity, id: string): Promise<Row | null> {
  // The table name comes from the fixed map above, never from input.
  return db.getFirstAsync<Row>(`SELECT * FROM ${TABLES[entity]} WHERE id = ?`, id);
}

function asRecord(value: unknown): Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Row) : {};
}

function queue(
  tx: SQLiteDatabase,
  entity: SyncEntity,
  entityId: string,
  op: 'create' | 'update' | 'delete',
  patch: Row,
  baseVersion: number,
  baseSnapshot: Row,
  now: string,
): Promise<void> {
  return coalesceOutboxEntry(tx, {
    id: randomUUID(),
    mutation_id: randomUUID(),
    entity,
    entity_id: entityId,
    op,
    patch: JSON.stringify(patch),
    base_version: baseVersion,
    base_snapshot: JSON.stringify(baseSnapshot),
    created_at: now,
  });
}

async function resolveFields(
  tx: SQLiteDatabase,
  entity: SyncEntity,
  entityId: string,
  conflicts: ConflictEntry[],
  resolutions: Record<string, Resolution>,
  now: string,
): Promise<void> {
  const row = await readRow(tx, entity, entityId);
  if (row === null) {
    return;
  }
  const patch: Row = {};
  const snapshot: Row = {};
  for (const conflict of conflicts) {
    const field = conflict.field_name;
    // Unanswered fields default to the server copy already shown locally: nothing is overwritten.
    if (field === null || resolutions[field] !== 'mine') {
      continue;
    }
    patch[field] = parseConflictValue(conflict.my_value);
    snapshot[field] = parseConflictValue(conflict.their_value);
  }
  // A time and its zone (or cost and currency) are one value: keeping mine for one half keeps
  // mine for the other, or the server would reject the half-pair.
  for (const group of pairedFieldGroups(entity)) {
    if (!group.some((field) => field in patch)) {
      continue;
    }
    for (const field of group.filter((member) => !(member in patch))) {
      const conflict = conflicts.find((c) => c.field_name === field);
      patch[field] =
        conflict === undefined ? (row[field] ?? null) : parseConflictValue(conflict.my_value);
      snapshot[field] =
        conflict === undefined ? (row[field] ?? null) : parseConflictValue(conflict.their_value);
    }
  }
  if (Object.keys(patch).length === 0) {
    return;
  }
  const parsed = getSyncEntityMeta(entity).updateSchema.safeParse(patch);
  if (!parsed.success) {
    throw new Error('Seçilen değerler geçerli değil.');
  }
  const version = typeof row.version === 'number' ? row.version : 0;
  await upsertWireRow(tx, entity, { ...row, ...patch, updated_at: now });
  await queue(tx, entity, entityId, 'update', patch, version, snapshot, now);
}

async function resolveRecord(
  tx: SQLiteDatabase,
  entity: SyncEntity,
  entityId: string,
  conflict: ConflictEntry,
  choice: Resolution,
  now: string,
): Promise<void> {
  const row = await readRow(tx, entity, entityId);
  if (row === null || choice === 'theirs') {
    // Accepting the other side needs no change: the local row already is the server copy.
    return;
  }
  const version = typeof row.version === 'number' ? row.version : 0;

  if (conflict.conflict_type === 'edit_vs_delete') {
    switch (entity) {
      case 'trips':
        await softDeleteTrip(tx, entityId, now);
        break;
      case 'destinations':
        await softDeleteDestination(tx, entityId, now);
        break;
      case 'trip_days':
        await softDeleteTripDay(tx, entityId, now);
        break;
      case 'itinerary_items':
        await softDeleteItem(tx, entityId, now);
        break;
      default: {
        const unreachable: never = entity;
        return unreachable;
      }
    }
    await queue(tx, entity, entityId, 'delete', {}, version, {}, now);
    return;
  }

  // Restore: the server has no un-delete operation (an update on a tombstone is always answered
  // with `conflict`), so the record comes back as a new copy carrying the user's edits.
  const edits = asRecord(parseConflictValue(conflict.my_value));
  const source: Row = { ...row, ...edits };
  const createPatch: Row = {};
  for (const field of CREATE_FIELDS[entity]) {
    createPatch[field] = source[field] ?? null;
  }
  const checked = getSyncEntityMeta(entity).createSchema.safeParse(createPatch);
  if (!checked.success) {
    throw new Error('Kayıt geri yüklenemedi.');
  }
  const newId = randomUUID();
  await upsertWireRow(tx, entity, {
    ...createPatch,
    id: newId,
    version: 0,
    server_seq: 0,
    created_at: now,
    updated_at: now,
    deleted_at: null,
  });
  await queue(tx, entity, newId, 'create', asRecord(checked.data), 0, {}, now);
}

/**
 * Applies the user's choices for one conflicted record: queues the resulting mutation, clears the
 * conflict rows and tells the sync provider there is something to push. All or nothing.
 */
export async function resolveConflict(
  db: SQLiteDatabase,
  entity: string,
  entityId: string,
  resolutions: Record<string, Resolution>,
): Promise<void> {
  const syncEntity = SyncEntity.safeParse(entity);
  const now = new Date().toISOString();

  await runInTransaction(db, async (tx) => {
    const conflicts = await getConflictsForEntity(tx, entity, entityId);
    if (conflicts.length === 0) {
      return;
    }
    if (syncEntity.success) {
      const recordConflict = conflicts.find((c) => c.conflict_type !== 'field');
      if (recordConflict !== undefined) {
        await resolveRecord(
          tx,
          syncEntity.data,
          entityId,
          recordConflict,
          resolutions[RECORD_RESOLUTION_KEY] ?? 'theirs',
          now,
        );
      } else {
        await resolveFields(tx, syncEntity.data, entityId, conflicts, resolutions, now);
      }
    }
    await removeConflictsForEntity(tx, entity, entityId);
  });
  emitLocalWrite();
}
