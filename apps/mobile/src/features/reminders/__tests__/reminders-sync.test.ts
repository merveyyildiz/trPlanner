import { applyPullChanges, getMaxServerSeq } from '@/features/trips/trip-repository';
import { fieldLabel, formatConflictValue, getRecordTitle } from '@/features/sync/conflict-labels';
import { createWorld, type World } from '@/test-utils/reminder-fixtures';

import { createReminder, updateReminder } from '../operations';
import { getRemindersForTarget, getVisibleReminderById } from '../repository';

jest.mock('expo-crypto', () => ({
  randomUUID: (): string => require('node:crypto').randomUUID(),
}));

let w: World;
beforeEach(async () => {
  w = await createWorld();
});

const wire = (over: Record<string, unknown>): Record<string, unknown> => ({
  id: 'srv-1',
  trip_id: w.tripId,
  item_id: w.itemId,
  stay_id: null,
  anchor: 'start',
  offset_minutes: 90,
  enabled: true,
  version: 1,
  server_seq: 40,
  created_at: '2026-05-01T00:00:00.000Z',
  updated_at: '2026-05-01T00:00:00.000Z',
  deleted_at: null,
  ...over,
});

describe('reminders in sync pull', () => {
  it('upserts server rows (boolean enabled), applies tombstones and moves the cursor', async () => {
    await applyPullChanges(w.db, [
      { entity: 'reminders', row: wire({}) },
      {
        entity: 'reminders',
        row: wire({
          id: 'srv-2',
          offset_minutes: 30,
          deleted_at: '2026-05-01T01:00:00.000Z',
          server_seq: 41,
        }),
      },
    ]);
    const rows = await getRemindersForTarget(w.db, { kind: 'item', itemId: w.itemId });
    expect(rows.map((r) => [r.id, r.offset_minutes, r.enabled])).toEqual([['srv-1', 90, true]]);
    expect(await getMaxServerSeq(w.db)).toBeGreaterThanOrEqual(41);
  });

  it('does not clobber a reminder with an unsent local edit', async () => {
    const id = await createReminder(w.db, {
      target: { kind: 'item', itemId: w.itemId },
      offsetMinutes: 60,
    });
    await applyPullChanges(w.db, [{ entity: 'reminders', row: wire({ id, offset_minutes: 999 }) }]);
    expect((await getVisibleReminderById(w.db, id))?.offset_minutes).toBe(60);
    await updateReminder(w.db, id, { offsetMinutes: 45 });
    expect((await getVisibleReminderById(w.db, id))?.offset_minutes).toBe(45);
  });

  it('a pulled reminder whose target is not live is invisible', async () => {
    await applyPullChanges(w.db, [
      {
        entity: 'reminders',
        row: wire({ item_id: null, stay_id: 'unknown-stay', anchor: 'check_in' }),
      },
    ]).catch(() => undefined);
    expect(await getRemindersForTarget(w.db, { kind: 'stay', stayId: 'unknown-stay' })).toEqual([]);
  });
});

describe('conflict labels', () => {
  it('labels the offset field and formats its values', async () => {
    expect(fieldLabel('offset_minutes')).toBe('Hatırlatma zamanı');
    expect(formatConflictValue('180', 'offset_minutes')).toBe('3 saat önce');
    expect(formatConflictValue('0', 'offset_minutes')).toBe('Tam saatinde');
  });

  it('titles a reminder conflict with its event', async () => {
    const id = await createReminder(w.db, {
      target: { kind: 'item', itemId: w.itemId },
      offsetMinutes: 60,
    });
    expect(await getRecordTitle(w.db, 'reminders', id)).toBe('Kolezyum');
  });
});
