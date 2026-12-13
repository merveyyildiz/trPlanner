import type { SQLiteDatabase } from 'expo-sqlite';
import { randomUUID } from 'expo-crypto';
import {
  REMINDERS_PER_TARGET_MAX,
  ReminderCreatePatch,
  ReminderUpdatePatch,
  resolveReminderEvent,
  type ReminderAnchor,
} from '@trplanner/shared';

import { emitLocalWrite } from '@/features/data/data-events';
import { runInTransaction } from '@/features/data/write-queue';
import { getItemById } from '@/features/itinerary/repository';
import { getStayById } from '@/features/stays/repository';
import {
  diffFields,
  enqueue,
  parseOrThrow,
  ValidationError,
} from '@/features/trips/mutation-helpers';

import {
  countVisibleRemindersForTarget,
  getLiveReminder,
  getRemindersForTarget,
  softDeleteReminder,
  upsertReminder,
} from './repository';
import type { Reminder, ReminderTarget } from './types';

export { ValidationError };

// One transaction per operation: reminder row + outbox entry. Target and anchor are fixed at
// create (the server rejects any other change, ADR 0021); only the offset is editable.

export const REMINDER_MESSAGES = {
  limit: `En fazla ${REMINDERS_PER_TARGET_MAX} hatırlatma eklenebilir. Yenisi için birini sil.`,
  duplicate: 'Bu hatırlatma zaten var.',
  range: '0 ile 7 gün arasında bir süre gir.',
  targetNotFound: 'Hatırlatmanın ekleneceği kayıt bulunamadı.',
  notFound: 'Hatırlatma bulunamadı.',
  noTime: 'Hatırlatma için önce saat ekle.',
  idea: 'Fikirlerdeki öğelere hatırlatma kurulamaz.',
  anchorMissing: 'Giriş ya da çıkış seçilmeli.',
} as const;

export interface CreateReminderInput {
  target: ReminderTarget;
  /** Items always use `start`; stays must name `check_in` or `check_out`. */
  anchor?: ReminderAnchor;
  offsetMinutes: number;
}

async function resolveTarget(
  tx: SQLiteDatabase,
  input: CreateReminderInput,
): Promise<{
  trip_id: string;
  item_id: string | null;
  stay_id: string | null;
  anchor: ReminderAnchor;
}> {
  const { target } = input;
  if (target.kind === 'item') {
    const item = await getItemById(tx, target.itemId);
    if (item === null) throw new ValidationError(REMINDER_MESSAGES.targetNotFound);
    const resolved = resolveReminderEvent({ type: 'item', item }, 'start');
    if (!resolved.ok) {
      throw new ValidationError(
        resolved.reason === 'idea' ? REMINDER_MESSAGES.idea : REMINDER_MESSAGES.noTime,
      );
    }
    return { trip_id: item.trip_id, item_id: item.id, stay_id: null, anchor: 'start' };
  }
  const stay = await getStayById(tx, target.stayId);
  if (stay === null) throw new ValidationError(REMINDER_MESSAGES.targetNotFound);
  if (input.anchor !== 'check_in' && input.anchor !== 'check_out') {
    throw new ValidationError(REMINDER_MESSAGES.anchorMissing);
  }
  const resolved = resolveReminderEvent({ type: 'stay', stay }, input.anchor);
  if (!resolved.ok) throw new ValidationError(REMINDER_MESSAGES.noTime);
  return { trip_id: stay.trip_id, item_id: null, stay_id: stay.id, anchor: input.anchor };
}

function checkOffset(offsetMinutes: number): void {
  if (!Number.isInteger(offsetMinutes) || offsetMinutes < 0 || offsetMinutes > 10_080) {
    throw new ValidationError(REMINDER_MESSAGES.range);
  }
}

function isDuplicate(
  existing: readonly Reminder[],
  anchor: ReminderAnchor,
  offsetMinutes: number,
  exceptId: string | null,
): boolean {
  return existing.some(
    (r) => r.id !== exceptId && r.anchor === anchor && r.offset_minutes === offsetMinutes,
  );
}

/**
 * Adds a reminder. Refuses a sixth visible reminder on the target (a stay's two anchors count
 * together) and an identical target + anchor + offset; the server accepts both (ADR 0021 Part 6),
 * so this is a device-only rule. Never creates anything on its own: the caller is a user tap.
 */
export async function createReminder(
  db: SQLiteDatabase,
  input: CreateReminderInput,
): Promise<string> {
  const id = randomUUID();
  const now = new Date().toISOString();
  checkOffset(input.offsetMinutes);
  await runInTransaction(db, async (tx) => {
    const target = await resolveTarget(tx, input);
    const existing = await getRemindersForTarget(tx, input.target);
    if (existing.length >= REMINDERS_PER_TARGET_MAX) {
      throw new ValidationError(REMINDER_MESSAGES.limit);
    }
    if (isDuplicate(existing, target.anchor, input.offsetMinutes, null)) {
      throw new ValidationError(REMINDER_MESSAGES.duplicate);
    }
    const patch = parseOrThrow(ReminderCreatePatch, {
      ...target,
      offset_minutes: input.offsetMinutes,
      enabled: true,
    });
    await upsertReminder(tx, {
      id,
      ...patch,
      version: 0,
      server_seq: 0,
      created_at: now,
      updated_at: now,
      deleted_at: null,
    });
    await enqueue(tx, {
      entity: 'reminders',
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

/** Changes the offset. A value another reminder of the same anchor already has is refused. */
export async function updateReminder(
  db: SQLiteDatabase,
  id: string,
  input: { offsetMinutes?: number },
): Promise<void> {
  const now = new Date().toISOString();
  if (input.offsetMinutes !== undefined) checkOffset(input.offsetMinutes);
  const changedSomething = await runInTransaction(db, async (tx) => {
    const current = await getLiveReminder(tx, id);
    if (current === null) throw new ValidationError(REMINDER_MESSAGES.notFound);
    const patch = parseOrThrow(ReminderUpdatePatch, { offset_minutes: input.offsetMinutes });
    const { changed, snapshot } = diffFields<Reminder>(current, patch);
    if (Object.keys(changed).length === 0) return false;
    if (patch.offset_minutes !== undefined) {
      const target: ReminderTarget =
        current.item_id !== null
          ? { kind: 'item', itemId: current.item_id }
          : { kind: 'stay', stayId: current.stay_id ?? '' };
      const siblings = await getRemindersForTarget(tx, target);
      if (isDuplicate(siblings, current.anchor, patch.offset_minutes, id)) {
        throw new ValidationError(REMINDER_MESSAGES.duplicate);
      }
    }
    await upsertReminder(tx, { ...current, ...changed, updated_at: now });
    await enqueue(tx, {
      entity: 'reminders',
      entityId: id,
      op: 'update',
      patch: changed,
      baseVersion: current.version,
      baseSnapshot: snapshot,
      now,
    });
    return true;
  });
  if (changedSomething) emitLocalWrite();
}

export async function deleteReminder(db: SQLiteDatabase, id: string): Promise<void> {
  const now = new Date().toISOString();
  const deleted = await runInTransaction(db, async (tx) => {
    const reminder = await getLiveReminder(tx, id);
    if (reminder === null) return false;
    await softDeleteReminder(tx, id, now);
    await enqueue(tx, {
      entity: 'reminders',
      entityId: id,
      op: 'delete',
      patch: {},
      baseVersion: reminder.version,
      baseSnapshot: {},
      now,
    });
    return true;
  });
  if (deleted) emitLocalWrite();
}

export { countVisibleRemindersForTarget };
