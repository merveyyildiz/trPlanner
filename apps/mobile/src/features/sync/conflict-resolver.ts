import { randomUUID } from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';
import { REMINDERS_PER_TARGET_MAX, SyncEntity, getSyncEntityMeta } from '@trplanner/shared';

import { softDeleteItem } from '@/features/itinerary/repository';
import { emitLocalWrite } from '@/features/data/data-events';
import { runInTransaction } from '@/features/data/write-queue';
import { restoreMealDetail, tombstoneMealDetail } from '@/features/meals/cascade';
import { softDeleteMealDetail } from '@/features/meals/repository';
import { softDeleteNote } from '@/features/notes/repository';
import {
  getRestorableExpenses,
  softDeleteBudget,
  softDeleteExpense,
} from '@/features/expenses/repository';
import { softDeleteReminder } from '@/features/reminders/repository';
import { softDeleteStay } from '@/features/stays/repository';
import { restoreTransportDetail, tombstoneTransportDetail } from '@/features/transport/cascade';
import { softDeleteTransport } from '@/features/transport/repository';
import { coalesceOutboxEntry } from '@/features/trips/outbox-repository';
import {
  softDeleteDestination,
  softDeleteTrip,
  softDeleteTripDay,
  upsertWireRow,
} from '@/features/trips/trip-repository';
import { addToOutbox } from '@/features/trips/outbox-repository';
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
  stays: 'stays',
  transport: 'transport',
  meal_details: 'meal_details',
  notes: 'notes',
  reminders: 'reminders',
  expenses: 'expenses',
  expense_budgets: 'expense_budgets',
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
  stays: [
    'trip_id',
    'name',
    'address',
    'timezone',
    'check_in_date',
    'check_in_time',
    'check_out_date',
    'check_out_time',
    'booking_ref',
    'booking_url',
    'cost_minor',
    'cost_currency',
  ],
  transport: [
    'trip_id',
    'mode',
    'carrier',
    'number',
    'from_name',
    'to_name',
    'from_code',
    'to_code',
    'terminal',
    'gate',
    'platform',
    'coach',
    'seat',
    'travel_class',
  ],
  meal_details: ['trip_id', 'meal_type', 'party_size', 'website'],
  notes: ['trip_id', 'day_id', 'item_id', 'stay_id', 'body', 'pinned'],
  reminders: ['trip_id', 'item_id', 'stay_id', 'anchor', 'offset_minutes', 'enabled'],
  expenses: [
    'trip_id',
    'item_id',
    'stay_id',
    'category',
    'amount_minor',
    'currency',
    'spent_on',
    'title',
    'note',
  ],
  expense_budgets: ['trip_id', 'category', 'currency', 'amount_minor'],
};

type Row = Record<string, unknown>;

async function readRow(db: SQLiteDatabase, entity: SyncEntity, id: string): Promise<Row | null> {
  // The table name comes from the fixed map above, never from input.
  const row = await db.getFirstAsync<Row>(`SELECT * FROM ${TABLES[entity]} WHERE id = ?`, id);
  if (row !== null && entity === 'notes') {
    // SQLite stores the flag as 0/1; the wire and the conflict values use a boolean.
    row.pinned = row.pinned === 1 || row.pinned === true;
  }
  if (row !== null && entity === 'reminders') {
    row.enabled = row.enabled === 1 || row.enabled === true;
  }
  return row;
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
    // Accepting the other side needs no change: the local row already is the server copy. The one
    // exception is a transport or meal item kept after my delete: its detail was tombstoned locally only
    // (no delete was sent), so it comes back with the item.
    if (
      row !== null &&
      entity === 'itinerary_items' &&
      conflict.conflict_type === 'edit_vs_delete' &&
      row.deleted_at === null
    ) {
      await restoreTransportDetail(tx, entityId);
      await restoreMealDetail(tx, entityId);
    }
    // A kept trip needs nothing here: its children were already restored when the conflict was
    // detected (sync-engine settleConflict), so trip and children were visible together all along.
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
        // Local-only detail tombstone, as everywhere else a transport item is deleted.
        await tombstoneTransportDetail(tx, entityId, now);
        await tombstoneMealDetail(tx, entityId, now);
        await softDeleteItem(tx, entityId, now);
        break;
      case 'stays':
        await softDeleteStay(tx, entityId, now);
        break;
      case 'transport':
        await softDeleteTransport(tx, entityId, now);
        break;
      case 'meal_details':
        await softDeleteMealDetail(tx, entityId, now);
        break;
      case 'notes':
        await softDeleteNote(tx, entityId, now);
        break;
      case 'reminders':
        await softDeleteReminder(tx, entityId, now);
        break;
      case 'expenses':
        await softDeleteExpense(tx, entityId, now);
        break;
      case 'expense_budgets':
        await softDeleteBudget(tx, entityId, now);
        break;
      default: {
        const unreachable: never = entity;
        return unreachable;
      }
    }
    if (entity === 'trips') {
      // Appended, never folded into an older entry (as in deleteTrip): the delete keeps `now` as
      // its created_at, the stamp a later conflict uses to find the children this call just hid.
      await addToOutbox(tx, {
        id: randomUUID(),
        mutation_id: randomUUID(),
        entity,
        entity_id: entityId,
        op: 'delete',
        patch: '{}',
        base_version: version,
        base_snapshot: '{}',
        created_at: now,
      });
      return;
    }
    await queue(tx, entity, entityId, 'delete', {}, version, {}, now);
    return;
  }

  // Restore: the server has no un-delete operation (an update on a tombstone is always answered
  // with `conflict`), so the record comes back as a new copy carrying the user's edits.
  if (entity === 'transport' || entity === 'meal_details') {
    // A detail's id must equal its item's id, so it cannot come back as a fresh copy and the
    // server cannot un-delete it. The transaction rolls back and the conflict stays for "theirs".
    throw new Error('Kayıt geri yüklenemedi.');
  }
  const edits = asRecord(parseConflictValue(conflict.my_value));
  const source: Row = { ...row, ...edits };
  const createPatch: Row = {};
  for (const field of CREATE_FIELDS[entity]) {
    createPatch[field] = source[field] ?? null;
  }
  if (entity === 'notes') {
    await retargetOrphanedNote(tx, createPatch);
  }
  if (entity === 'expenses') {
    // A link to a record that is gone would hide the copy at once; the money record stays, unlinked.
    for (const [column, table] of [
      ['item_id', 'itinerary_items'],
      ['stay_id', 'stays'],
    ] as const) {
      const targetId = createPatch[column];
      if (typeof targetId !== 'string') continue;
      // Table names come from the fixed list above, never from input.
      const live = await tx.getFirstAsync<{ id: string }>(
        `SELECT id FROM ${table} WHERE id = ? AND deleted_at IS NULL`,
        targetId,
      );
      if (live === null) createPatch[column] = null;
    }
  }
  if (entity === 'reminders' && !(await reminderTargetIsLive(tx, createPatch))) {
    // A reminder of a deleted event has no meaning and would be hidden at once: nothing to restore.
    throw new Error('Kayıt geri yüklenemedi.');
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
  if (entity === 'itinerary_items' && createPatch.kind === 'transport') {
    await restoreDetailCopy(tx, 'transport', entityId, newId, now);
  }
  if (entity === 'itinerary_items' && createPatch.kind === 'meal') {
    await restoreDetailCopy(tx, 'meal_details', entityId, newId, now);
  }
  if (entity === 'itinerary_items' || entity === 'stays') {
    await restoreReminderCopies(tx, entity, entityId, newId, now);
    await restoreExpenseCopies(tx, entity, entityId, newId, now);
  }
}

/**
 * Decision 6 = B (ADR 0023): the restored item/stay keeps its expenses. They are still on the
 * device, hidden by the live-parent join, so each comes back as a create under the new target id,
 * queued after the target's create. Rows the server cascaded together with the target and rows
 * still live come back; an expense the user deleted earlier stays deleted. The user's own
 * unresolved edits of an expense (conflicts) win over the server copy and are then closed.
 */
async function restoreExpenseCopies(
  tx: SQLiteDatabase,
  entity: 'itinerary_items' | 'stays',
  oldId: string,
  newId: string,
  now: string,
): Promise<void> {
  const column = entity === 'itinerary_items' ? 'item_id' : 'stay_id';
  const rows = await getRestorableExpenses(
    tx,
    entity === 'itinerary_items'
      ? { kind: 'item', itemId: oldId }
      : { kind: 'stay', stayId: oldId },
  );
  for (const row of rows) {
    const mine: Row = {};
    for (const conflict of await getConflictsForEntity(tx, 'expenses', row.id)) {
      if (conflict.conflict_type === 'field' && conflict.field_name !== null) {
        mine[conflict.field_name] = parseConflictValue(conflict.my_value);
      } else if (conflict.conflict_type === 'delete_vs_edit') {
        Object.assign(mine, asRecord(parseConflictValue(conflict.my_value)));
      }
    }
    const source: Row = { ...row, ...mine };
    const createPatch: Row = {};
    for (const field of CREATE_FIELDS.expenses) {
      createPatch[field] = source[field] ?? null;
    }
    createPatch.item_id = null;
    createPatch.stay_id = null;
    createPatch[column] = newId;
    const checked = getSyncEntityMeta('expenses').createSchema.safeParse(createPatch);
    if (!checked.success) continue;
    const copyId = randomUUID();
    await upsertWireRow(tx, 'expenses', {
      ...createPatch,
      id: copyId,
      version: 0,
      server_seq: 0,
      created_at: now,
      updated_at: now,
      deleted_at: null,
    });
    await queue(tx, 'expenses', copyId, 'create', asRecord(checked.data), 0, {}, now);
    await removeConflictsForEntity(tx, 'expenses', row.id);
  }
}

/**
 * The restored item/stay keeps its reminders: copies under the new target id, queued after the
 * target's create so the server finds the parent. The server cascades a target delete to its
 * reminders with the same `deleted_at`, so rows still live (cascade not pulled yet) and rows
 * tombstoned by that cascade come back; a reminder the user deleted earlier stays deleted. At most
 * REMINDERS_PER_TARGET_MAX are copied and a repeated (anchor, offset) is skipped (ADR 0021).
 */
async function restoreReminderCopies(
  tx: SQLiteDatabase,
  entity: 'itinerary_items' | 'stays',
  oldId: string,
  newId: string,
  now: string,
): Promise<void> {
  const [targetTable, column] =
    entity === 'itinerary_items'
      ? (['itinerary_items', 'item_id'] as const)
      : (['stays', 'stay_id'] as const);
  // Table and column names come from the two literals above, never from input.
  const rows = await tx.getAllAsync<Row>(
    `SELECT * FROM reminders
      WHERE ${column} = ?
        AND (deleted_at IS NULL
             OR deleted_at = (SELECT deleted_at FROM ${targetTable} WHERE id = ?))
      ORDER BY offset_minutes DESC, id ASC`,
    oldId,
    oldId,
  );
  const seen = new Set<string>();
  for (const row of rows) {
    if (seen.size >= REMINDERS_PER_TARGET_MAX) break;
    // The user's own edits of this reminder (an offset they changed) win over the server copy. When
    // the target's delete cascaded to the reminder, a pending edit became a `delete_vs_edit`
    // conflict whose `my_value` is the whole patch; field conflicts carry one field each.
    const mine: Row = {};
    for (const conflict of await getConflictsForEntity(tx, 'reminders', String(row.id))) {
      if (conflict.conflict_type === 'field' && conflict.field_name !== null) {
        mine[conflict.field_name] = parseConflictValue(conflict.my_value);
      } else if (conflict.conflict_type === 'delete_vs_edit') {
        Object.assign(mine, asRecord(parseConflictValue(conflict.my_value)));
      }
    }
    const source: Row = { ...row, enabled: row.enabled === 1 || row.enabled === true, ...mine };
    const createPatch: Row = {};
    for (const field of CREATE_FIELDS.reminders) {
      createPatch[field] = source[field] ?? null;
    }
    createPatch[column] = newId;
    // After merging: the edited offset is what the copy will have, so that is what must be unique.
    const signature = `${String(createPatch.anchor)}:${String(createPatch.offset_minutes)}`;
    if (seen.has(signature)) continue;
    const checked = getSyncEntityMeta('reminders').createSchema.safeParse(createPatch);
    if (!checked.success) continue;
    const copyId = randomUUID();
    await upsertWireRow(tx, 'reminders', {
      ...createPatch,
      id: copyId,
      version: 0,
      server_seq: 0,
      created_at: now,
      updated_at: now,
      deleted_at: null,
    });
    await queue(tx, 'reminders', copyId, 'create', asRecord(checked.data), 0, {}, now);
    await removeConflictsForEntity(tx, 'reminders', String(row.id));
    seen.add(signature);
  }
}

async function reminderTargetIsLive(tx: SQLiteDatabase, createPatch: Row): Promise<boolean> {
  const [table, id] =
    typeof createPatch.item_id === 'string'
      ? (['itinerary_items', createPatch.item_id] as const)
      : (['stays', createPatch.stay_id] as const);
  if (typeof id !== 'string') return false;
  // Table names come from the two literals above, never from input.
  const live = await tx.getFirstAsync<{ id: string }>(
    `SELECT id FROM ${table} WHERE id = ? AND deleted_at IS NULL`,
    id,
  );
  return live !== null;
}

const NOTE_TARGETS = [
  ['day_id', 'trip_days'],
  ['item_id', 'itinerary_items'],
  ['stay_id', 'stays'],
] as const;

/**
 * A restored note copy must stay visible: if its day/item/stay is gone locally (deleted on the
 * other device) it would be hidden by the live-parent join and tombstoned by the server, losing
 * the text the user chose to keep. It is re-targeted to the trip instead.
 */
async function retargetOrphanedNote(tx: SQLiteDatabase, createPatch: Row): Promise<void> {
  for (const [column, table] of NOTE_TARGETS) {
    const targetId = createPatch[column];
    if (typeof targetId !== 'string') continue;
    // Table names come from the fixed list above, never from input.
    const live = await tx.getFirstAsync<{ id: string }>(
      `SELECT id FROM ${table} WHERE id = ? AND deleted_at IS NULL`,
      targetId,
    );
    if (live === null) {
      createPatch[column] = null;
    }
  }
}

/** The restored transport/meal item keeps its detail: a copy under the new item id, queued after the item. */
async function restoreDetailCopy(
  tx: SQLiteDatabase,
  detailEntity: 'transport' | 'meal_details',
  oldId: string,
  newId: string,
  now: string,
): Promise<void> {
  const detail = await readRow(tx, detailEntity, oldId);
  if (detail === null) {
    return;
  }
  // The user's own detail edits that conflicted live in separate `transport` conflicts. Restoring
  // the item carries them into the copy (a pair's halves are always contested together, so the
  // merge keeps pairs whole) and closes those conflicts: nothing is left that could only be
  // answered with "theirs".
  const mine: Row = {};
  for (const conflict of await getConflictsForEntity(tx, detailEntity, oldId)) {
    if (conflict.conflict_type === 'field' && conflict.field_name !== null) {
      mine[conflict.field_name] = parseConflictValue(conflict.my_value);
    }
  }
  const source: Row = { ...detail, ...mine };
  const createPatch: Row = {};
  for (const field of CREATE_FIELDS[detailEntity]) {
    createPatch[field] = source[field] ?? null;
  }
  await removeConflictsForEntity(tx, detailEntity, oldId);
  const checked = getSyncEntityMeta(detailEntity).createSchema.safeParse(createPatch);
  if (!checked.success) {
    throw new Error('Kayıt geri yüklenemedi.');
  }
  await upsertWireRow(tx, detailEntity, {
    ...createPatch,
    id: newId,
    version: 0,
    server_seq: 0,
    created_at: now,
    updated_at: now,
    deleted_at: null,
  });
  await queue(tx, detailEntity, newId, 'create', asRecord(checked.data), 0, {}, now);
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
