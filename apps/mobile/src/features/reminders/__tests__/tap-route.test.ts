import { deleteItem, moveItemToDay, moveItemToIdeas } from '@/features/itinerary/operations';
import { deleteStay } from '@/features/stays/operations';
import { deleteTrip } from '@/features/trips/trip-operations';
import { createWorld, type World } from '@/test-utils/reminder-fixtures';

import { createReminder } from '../operations';
import {
  createTapDeduper,
  parseReminderTapData,
  resolveReminderTap,
  TAP_MESSAGES,
} from '../tap-route';

jest.mock('expo-crypto', () => ({
  randomUUID: (): string => require('node:crypto').randomUUID(),
}));

let w: World;
beforeEach(async () => {
  w = await createWorld();
});

const payload = (over: Record<string, unknown>): Record<string, unknown> => ({
  v: 1,
  kind: 'reminder',
  reminderId: 'r1',
  tripId: w.tripId,
  target: 'item',
  targetId: w.itemId,
  ...over,
});
const open = (kind: string, id: string): string => `?open=${encodeURIComponent(`${kind}:${id}`)}`;

describe('parseReminderTapData', () => {
  it('accepts only the v1 reminder payload', () => {
    expect(parseReminderTapData(null)).toBeNull();
    expect(parseReminderTapData({ v: 2, kind: 'reminder' })).toBeNull();
    expect(parseReminderTapData(payload({ target: 'day' }))).toBeNull();
    expect(parseReminderTapData(payload({ kind: 'other' }))).toBeNull();
    expect(parseReminderTapData(payload({}))).toMatchObject({ reminderId: 'r1', target: 'item' });
  });
});

describe('resolveReminderTap', () => {
  it('ignores something that is not a reminder payload', async () => {
    expect(await resolveReminderTap(w.db, { url: 'x' })).toBeNull();
  });

  it('item on a day opens that day with the item sheet', async () => {
    expect(await resolveReminderTap(w.db, payload({}))).toEqual({
      kind: 'open',
      href: `/trips/${w.tripId}/days/${w.dayIds[1]}${open('item', w.itemId)}`,
      message: null,
    });
  });

  it("uses the item's CURRENT day, not the one at scheduling time", async () => {
    await moveItemToDay(w.db, w.itemId, w.dayIds[2] ?? '');
    const result = await resolveReminderTap(w.db, payload({}));
    expect(result).toMatchObject({
      href: expect.stringContaining(`/days/${w.dayIds[2]}`) as string,
    });
  });

  it('an item moved to Fikirler opens the ideas view', async () => {
    await moveItemToIdeas(w.db, w.itemId);
    expect(await resolveReminderTap(w.db, payload({}))).toMatchObject({
      kind: 'open',
      href: `/trips/${w.tripId}/days/ideas${open('item', w.itemId)}`,
    });
  });

  it('stay: check-in and check-out reminders open their own day', async () => {
    const inId = await createReminder(w.db, {
      target: { kind: 'stay', stayId: w.stayId },
      anchor: 'check_in',
      offsetMinutes: 60,
    });
    const outId = await createReminder(w.db, {
      target: { kind: 'stay', stayId: w.stayId },
      anchor: 'check_out',
      offsetMinutes: 60,
    });
    const base = { target: 'stay', targetId: w.stayId };
    expect(await resolveReminderTap(w.db, payload({ ...base, reminderId: inId }))).toMatchObject({
      href: `/trips/${w.tripId}/days/${w.dayIds[0]}${open('stay', w.stayId)}`,
    });
    expect(await resolveReminderTap(w.db, payload({ ...base, reminderId: outId }))).toMatchObject({
      href: `/trips/${w.tripId}/days/${w.dayIds[2]}${open('stay', w.stayId)}`,
    });
  });

  it('a deleted item or stay goes to the trip overview with a message', async () => {
    await deleteItem(w.db, w.itemId);
    await deleteStay(w.db, w.stayId);
    const expected = {
      kind: 'fallback',
      href: `/trips/${w.tripId}/overview`,
      message: TAP_MESSAGES.targetGone,
    };
    expect(await resolveReminderTap(w.db, payload({}))).toEqual(expected);
    expect(await resolveReminderTap(w.db, payload({ target: 'stay', targetId: w.stayId }))).toEqual(
      expected,
    );
  });

  it('a deleted trip, or one that is not in this account, goes to the trips list', async () => {
    const gone = { kind: 'fallback', href: '/trips', message: TAP_MESSAGES.tripGone };
    expect(await resolveReminderTap(w.db, payload({ tripId: 'someone-elses-trip' }))).toEqual(gone);
    await deleteTrip(w.db, w.tripId);
    expect(await resolveReminderTap(w.db, payload({}))).toEqual(gone);
  });

  it('an item that belongs to another trip is treated as gone', async () => {
    const result = await resolveReminderTap(w.db, payload({ targetId: 'unknown-item' }));
    expect(result).toMatchObject({ kind: 'fallback', message: TAP_MESSAGES.targetGone });
  });
});

describe('createTapDeduper', () => {
  it('accepts a tap once inside the window and again after it', () => {
    const accept = createTapDeduper(1000);
    expect(accept('a', 0)).toBe(true);
    expect(accept('a', 500)).toBe(false);
    expect(accept('b', 600)).toBe(true);
    expect(accept('a', 2000)).toBe(true);
  });
});
