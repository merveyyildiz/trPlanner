import { RECORD_RESOLUTION_KEY, resolveConflict } from '@/features/sync/conflict-resolver';
import { getOutboxEntries } from '@/features/trips/outbox-repository';
import { createWorld, markAllSynced, type World } from '@/test-utils/reminder-fixtures';

import { createReminder } from '../operations';

jest.mock('expo-crypto', () => ({
  randomUUID: (): string => require('node:crypto').randomUUID(),
}));

let w: World;
let id: string;
beforeEach(async () => {
  w = await createWorld();
  id = await createReminder(w.db, {
    target: { kind: 'item', itemId: w.itemId },
    offsetMinutes: 60,
  });
  await markAllSynced(w.db);
});

const addConflict = (
  type: string,
  field: string | null,
  mine: string | null,
  theirs: string | null,
) =>
  w.db.runAsync(
    `INSERT INTO conflicts (id, entity, entity_id, conflict_type, field_name, my_value, their_value, base_value, created_at)
     VALUES (?, 'reminders', ?, ?, ?, ?, ?, '60', '2026-05-01T00:00:00.000Z')`,
    `c-${type}`,
    id,
    type,
    field,
    mine,
    theirs,
  );

describe('reminder conflicts', () => {
  it('keep mine on offset_minutes queues an update with the base snapshot', async () => {
    await w.db.runAsync('UPDATE reminders SET offset_minutes = 120');
    await addConflict('field', 'offset_minutes', '30', '120');
    await resolveConflict(w.db, 'reminders', id, { offset_minutes: 'mine' });
    const [entry] = await getOutboxEntries(w.db);
    expect(entry).toMatchObject({ entity: 'reminders', op: 'update' });
    expect(JSON.parse(entry?.patch ?? '{}')).toEqual({ offset_minutes: 30 });
    const row = await w.db.getFirstAsync<{ offset_minutes: number; enabled: number }>(
      'SELECT offset_minutes, enabled FROM reminders WHERE id = ?',
      id,
    );
    expect(row).toEqual({ offset_minutes: 30, enabled: 1 });
  });

  it('delete vs edit, keep mine: comes back as a new create when the event is alive', async () => {
    await w.db.runAsync("UPDATE reminders SET deleted_at = '2026-05-01T01:00:00.000Z'");
    await addConflict('delete_vs_edit', null, null, null);
    await resolveConflict(w.db, 'reminders', id, { [RECORD_RESOLUTION_KEY]: 'mine' });
    const [entry] = await getOutboxEntries(w.db);
    expect(entry).toMatchObject({ entity: 'reminders', op: 'create' });
    expect(entry?.entity_id).not.toBe(id);
    expect(JSON.parse(entry?.patch ?? '{}')).toMatchObject({
      item_id: w.itemId,
      anchor: 'start',
      offset_minutes: 60,
      enabled: true,
    });
  });

  describe('restore with my edits after the event/stay was deleted on another device', () => {
    const DELETED = '2026-05-01T01:00:00.000Z';
    let n = 0;
    const insertReminder = (
      target: { itemId: string } | { stayId: string },
      offset: number,
      deletedAt: string | null,
    ) => {
      n += 1;
      const itemId = 'itemId' in target ? target.itemId : null;
      const stayId = 'stayId' in target ? target.stayId : null;
      return w.db.runAsync(
        `INSERT INTO reminders (id, trip_id, item_id, stay_id, anchor, offset_minutes, enabled,
                                version, server_seq, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, 1, 1, ?, ?, ?)`,
        `r-extra-${n}`,
        w.tripId,
        itemId,
        stayId,
        itemId === null ? 'check_in' : 'start',
        offset,
        DELETED,
        DELETED,
        deletedAt,
      );
    };
    const deleteItemRemotely = async () => {
      await w.db.runAsync(
        'UPDATE itinerary_items SET deleted_at = ? WHERE id = ?',
        DELETED,
        w.itemId,
      );
      await w.db.runAsync(
        `INSERT INTO conflicts (id, entity, entity_id, conflict_type, field_name, my_value, their_value, base_value, created_at)
         VALUES ('c-item', 'itinerary_items', ?, 'delete_vs_edit', NULL, '{"title":"Forum"}', NULL, NULL, ?)`,
        w.itemId,
        DELETED,
      );
    };
    const position = (entries: { entity_id: string }[], entityId: string | undefined) =>
      entries.findIndex((e) => e.entity_id === entityId);
    const createsOf = async (entity: string) =>
      (await getOutboxEntries(w.db)).filter((e) => e.entity === entity && e.op === 'create');

    it('copies live reminders onto the new item, queued after the item create', async () => {
      await insertReminder({ itemId: w.itemId }, 180, null);
      await deleteItemRemotely();
      await resolveConflict(w.db, 'itinerary_items', w.itemId, { [RECORD_RESOLUTION_KEY]: 'mine' });

      const entries = await getOutboxEntries(w.db);
      const itemCreate = entries.find((e) => e.entity === 'itinerary_items' && e.op === 'create');
      expect(itemCreate).toBeDefined();
      const copies = await createsOf('reminders');
      expect(copies.map((c) => JSON.parse(c.patch).offset_minutes).sort((a, b) => a - b)).toEqual([
        60, 180,
      ]);
      for (const copy of copies) {
        expect(JSON.parse(copy.patch)).toMatchObject({
          item_id: itemCreate?.entity_id,
          anchor: 'start',
          enabled: true,
        });
        expect(copy.entity_id).not.toBe(id);
        expect(position(entries, copy.entity_id)).toBeGreaterThan(
          position(entries, itemCreate?.entity_id),
        );
      }
      const visible = await w.db.getAllAsync(
        'SELECT id FROM reminders WHERE item_id = ? AND deleted_at IS NULL',
        itemCreate?.entity_id ?? '',
      );
      expect(visible).toHaveLength(2);
    });

    it('also restores reminders the server cascade already tombstoned, but not earlier user deletes', async () => {
      await w.db.runAsync('UPDATE reminders SET deleted_at = ? WHERE id = ?', DELETED, id);
      await insertReminder({ itemId: w.itemId }, 30, '2026-04-30T00:00:00.000Z');
      await deleteItemRemotely();
      await resolveConflict(w.db, 'itinerary_items', w.itemId, { [RECORD_RESOLUTION_KEY]: 'mine' });
      const copies = await createsOf('reminders');
      expect(copies.map((c) => JSON.parse(c.patch).offset_minutes)).toEqual([60]);
    });

    it('carries a pending offset edit that the cascade turned into a delete_vs_edit conflict', async () => {
      await w.db.runAsync('UPDATE reminders SET deleted_at = ? WHERE id = ?', DELETED, id);
      await addConflict('delete_vs_edit', null, '{"offset_minutes":30}', null);
      await deleteItemRemotely();
      await resolveConflict(w.db, 'itinerary_items', w.itemId, { [RECORD_RESOLUTION_KEY]: 'mine' });
      const copies = await createsOf('reminders');
      expect(copies.map((c) => JSON.parse(c.patch).offset_minutes)).toEqual([30]);
      const left = await w.db.getAllAsync(
        "SELECT id FROM conflicts WHERE entity = 'reminders' AND entity_id = ?",
        id,
      );
      expect(left).toEqual([]);
    });

    it('dedupes on the edited offset, not the stored one', async () => {
      await insertReminder({ itemId: w.itemId }, 30, null);
      await addConflict('delete_vs_edit', null, '{"offset_minutes":30}', null);
      await deleteItemRemotely();
      await resolveConflict(w.db, 'itinerary_items', w.itemId, { [RECORD_RESOLUTION_KEY]: 'mine' });
      const copies = await createsOf('reminders');
      expect(copies.map((c) => JSON.parse(c.patch).offset_minutes)).toEqual([30]);
    });

    it('copies at most five and skips duplicates of (anchor, offset)', async () => {
      for (const offset of [120, 180, 240, 300, 360, 420]) {
        await insertReminder({ itemId: w.itemId }, offset, null);
      }
      await insertReminder({ itemId: w.itemId }, 60, null);
      await deleteItemRemotely();
      await resolveConflict(w.db, 'itinerary_items', w.itemId, { [RECORD_RESOLUTION_KEY]: 'mine' });
      const offsets = (await createsOf('reminders')).map((c) => JSON.parse(c.patch).offset_minutes);
      expect(offsets).toHaveLength(5);
      expect(new Set(offsets).size).toBe(5);
    });

    it('copies a stay reminder onto the restored stay', async () => {
      const stayReminder = await createReminder(w.db, {
        target: { kind: 'stay', stayId: w.stayId },
        anchor: 'check_in',
        offsetMinutes: 120,
      });
      await markAllSynced(w.db);
      await w.db.runAsync('UPDATE stays SET deleted_at = ? WHERE id = ?', DELETED, w.stayId);
      await w.db.runAsync(
        `INSERT INTO conflicts (id, entity, entity_id, conflict_type, field_name, my_value, their_value, base_value, created_at)
         VALUES ('c-stay', 'stays', ?, 'delete_vs_edit', NULL, '{"name":"Hotel Roma"}', NULL, NULL, ?)`,
        w.stayId,
        DELETED,
      );
      await resolveConflict(w.db, 'stays', w.stayId, { [RECORD_RESOLUTION_KEY]: 'mine' });
      const entries = await getOutboxEntries(w.db);
      const stayCreate = entries.find((e) => e.entity === 'stays' && e.op === 'create');
      const [copy] = await createsOf('reminders');
      expect(copy?.entity_id).not.toBe(stayReminder);
      expect(JSON.parse(copy?.patch ?? '{}')).toMatchObject({
        stay_id: stayCreate?.entity_id,
        anchor: 'check_in',
        offset_minutes: 120,
      });
      expect(position(entries, copy?.entity_id)).toBeGreaterThan(
        position(entries, stayCreate?.entity_id),
      );
    });
  });

  it('delete vs edit, keep mine: refuses to resurrect a reminder of a deleted event', async () => {
    await w.db.runAsync("UPDATE reminders SET deleted_at = '2026-05-01T01:00:00.000Z'");
    await w.db.runAsync("UPDATE itinerary_items SET deleted_at = '2026-05-01T01:00:00.000Z'");
    await addConflict('delete_vs_edit', null, null, null);
    await expect(
      resolveConflict(w.db, 'reminders', id, { [RECORD_RESOLUTION_KEY]: 'mine' }),
    ).rejects.toThrow();
    expect(await getOutboxEntries(w.db)).toEqual([]);
  });
});
