import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import { getDb } from '../../db/client.js';
import { reminders, userSyncState } from '../../db/schema.js';
import { uuidv7 } from '../../lib/uuid.js';
import {
  cleanDb,
  createDay,
  createDestination,
  createItem,
  createReminder,
  createStay,
  createTrip,
  makeMutation,
  pull,
  push,
  registerUser,
  type App,
  type TestUser,
} from '../../test/helpers.js';

// Reminders sync through POST /v1/sync/push and GET /v1/sync/pull as the entity `reminders`
// (ADR 0021); there are no REST routes, so these are the endpoint tests.

let app: App;
let alice: TestUser;
let bob: TestUser;

beforeAll(async () => {
  app = await buildApp({ rateLimitEnabled: false });
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

beforeEach(async () => {
  await cleanDb();
  alice = await registerUser(app, 'alice@example.com');
  bob = await registerUser(app, 'bob@example.com');
});

async function pushOne(user: TestUser, mutation: unknown) {
  const res = await push(app, user.token, [mutation]);
  expect(res.statusCode).toBe(200);
  return res.json().results[0] as Record<string, unknown>;
}

async function lastSeq(userId: string): Promise<number> {
  const [row] = await getDb().select().from(userSyncState).where(eq(userSyncState.userId, userId));
  return row?.lastSeq ?? -1;
}

async function getReminder(id: string) {
  const [row] = await getDb().select().from(reminders).where(eq(reminders.id, id));
  return row;
}

interface Setup {
  tripId: string;
  dayId: string;
  itemId: string;
  stayId: string;
}

// Trip (seq 1), destination (2), day (3), transport item (4), stay (5).
async function setupTrip(user: TestUser): Promise<Setup> {
  const tripId = uuidv7();
  const dayId = uuidv7();
  const itemId = uuidv7();
  const stayId = uuidv7();
  const res = await push(app, user.token, [
    createTrip(tripId, { start_date: '2026-05-10', end_date: '2026-05-12' }),
    createDestination(tripId),
    createDay(tripId, '2026-05-10', dayId),
    createItem(tripId, dayId, itemId, {
      kind: 'transport',
      title: 'TK1035',
      start_local: '2026-05-10T22:30',
      start_tz: 'Europe/Istanbul',
    }),
    createStay(tripId, stayId, { check_in_time: '15:00', check_out_time: '11:00' }),
  ]);
  expect(res.json().results.map((r: { status: string }) => r.status)).toEqual(
    Array<string>(5).fill('applied'),
  );
  return { tripId, dayId, itemId, stayId };
}

const op = (
  entity: string,
  entityId: string,
  kind: 'update' | 'delete',
  baseVersion: number,
  patch: Record<string, unknown> = {},
) => makeMutation({ entity: entity as 'reminders', entityId, op: kind, baseVersion, patch });

describe('reminders push: create', () => {
  it('creates an item reminder with defaults, version 1 and the next server_seq', async () => {
    const { tripId, itemId } = await setupTrip(alice);
    const id = uuidv7();
    const result = await pushOne(alice, createReminder(tripId, id, { item_id: itemId }));
    expect(result).toEqual({ status: 'applied', version: 1, serverSeq: 6 });
    expect(await getReminder(id)).toMatchObject({
      userId: alice.userId,
      tripId,
      itemId,
      stayId: null,
      anchor: 'start',
      offsetMinutes: 180,
      enabled: true,
      deletedAt: null,
      version: 1,
    });
  });

  it('creates check-in and check-out reminders on a stay', async () => {
    const { tripId, stayId } = await setupTrip(alice);
    const a = uuidv7();
    const b = uuidv7();
    for (const [id, anchor, offset] of [
      [a, 'check_in', 180],
      [b, 'check_out', 60],
    ] as const) {
      expect(
        await pushOne(
          alice,
          createReminder(tripId, id, { stay_id: stayId, anchor, offset_minutes: offset }),
        ),
      ).toMatchObject({ status: 'applied' });
    }
    expect(await getReminder(a)).toMatchObject({ itemId: null, stayId, anchor: 'check_in' });
    expect(await getReminder(b)).toMatchObject({ anchor: 'check_out', offsetMinutes: 60 });
  });

  it('accepts offsets 0 and 10080 and a disabled reminder', async () => {
    const { tripId, itemId } = await setupTrip(alice);
    for (const patch of [{ offset_minutes: 0 }, { offset_minutes: 10_080 }, { enabled: false }]) {
      expect(
        await pushOne(alice, createReminder(tripId, uuidv7(), { item_id: itemId, ...patch })),
      ).toMatchObject({ status: 'applied' });
    }
  });

  it('allows duplicates of the same rule (offline devices may both add it)', async () => {
    const { tripId, itemId } = await setupTrip(alice);
    for (let n = 0; n < 2; n += 1) {
      expect(
        await pushOne(alice, createReminder(tripId, uuidv7(), { item_id: itemId })),
      ).toMatchObject({ status: 'applied' });
    }
  });

  it('accepts a reminder created in the same batch as its target', async () => {
    const tripId = uuidv7();
    const itemId = uuidv7();
    const id = uuidv7();
    const res = await push(app, alice.token, [
      createTrip(tripId),
      createItem(tripId, null, itemId),
      createReminder(tripId, id, { item_id: itemId }),
    ]);
    expect(res.json().results.map((r: { status: string }) => r.status)).toEqual([
      'applied',
      'applied',
      'applied',
    ]);
    expect(await getReminder(id)).toMatchObject({ itemId });
  });

  it('returns the reminder on pull in snake_case without user_id', async () => {
    const { tripId, stayId } = await setupTrip(alice);
    const id = uuidv7();
    await pushOne(
      alice,
      createReminder(tripId, id, { stay_id: stayId, anchor: 'check_out', offset_minutes: 60 }),
    );
    const { changes } = (await pull(app, alice.token, '?cursor=5')).json();
    expect(changes).toHaveLength(1);
    expect(changes[0].entity).toBe('reminders');
    expect(changes[0].row).toEqual({
      id,
      trip_id: tripId,
      item_id: null,
      stay_id: stayId,
      anchor: 'check_out',
      offset_minutes: 60,
      enabled: true,
      version: 1,
      server_seq: 6,
      created_at: expect.any(String),
      updated_at: expect.any(String),
      deleted_at: null,
    });
  });
});

describe('reminders push: validation (every CHECK is a 4xx-style rejection, not a 500)', () => {
  const cases: Array<[string, (s: Setup) => Record<string, unknown>]> = [
    ['both targets', (s) => ({ item_id: s.itemId, stay_id: s.stayId })],
    ['no target', () => ({})],
    ['an item with a stay anchor', (s) => ({ item_id: s.itemId, anchor: 'check_in' })],
    ['a stay with the start anchor', (s) => ({ stay_id: s.stayId, anchor: 'start' })],
    ['an unknown anchor', (s) => ({ item_id: s.itemId, anchor: 'arrival' })],
    ['a negative offset', (s) => ({ item_id: s.itemId, offset_minutes: -1 })],
    ['an offset over 7 days', (s) => ({ item_id: s.itemId, offset_minutes: 10_081 })],
    ['a fractional offset', (s) => ({ item_id: s.itemId, offset_minutes: 1.5 })],
    ['an absolute time field', (s) => ({ item_id: s.itemId, absolute_local: '2026-05-10T09:00' })],
    ['a non-boolean enabled', (s) => ({ item_id: s.itemId, enabled: 'yes' })],
    ['a malformed target id', () => ({ item_id: 'not-a-uuid' })],
  ];

  it.each(cases)('rejects %s', async (_name, build) => {
    const setup = await setupTrip(alice);
    const id = uuidv7();
    expect(await pushOne(alice, createReminder(setup.tripId, id, build(setup)))).toMatchObject({
      status: 'rejected',
      code: 'SYNC_MUTATION_INVALID',
    });
    expect(await getReminder(id)).toBeUndefined();
  });

  it('keeps the database CHECKs as a backstop', async () => {
    const { tripId, itemId, stayId } = await setupTrip(alice);
    const base = {
      userId: alice.userId,
      tripId,
      serverSeq: 99,
      anchor: 'start',
      offsetMinutes: 10,
    };
    const insert = (values: Partial<typeof reminders.$inferInsert>) =>
      getDb()
        .insert(reminders)
        .values({ ...base, id: uuidv7(), ...values });
    await expect(insert({ itemId, stayId })).rejects.toThrow();
    await expect(insert({})).rejects.toThrow();
    await expect(insert({ itemId, anchor: 'check_in' })).rejects.toThrow();
    await expect(insert({ stayId, anchor: 'start' })).rejects.toThrow();
    await expect(insert({ itemId, offsetMinutes: -1 })).rejects.toThrow();
    await expect(insert({ itemId, offsetMinutes: 10_081 })).rejects.toThrow();
  });

  it('rejects an update that changes the target or anchor, is out of range or empty', async () => {
    const { tripId, itemId, stayId } = await setupTrip(alice);
    const id = uuidv7();
    await pushOne(alice, createReminder(tripId, id, { item_id: itemId }));
    const patches = [
      { item_id: itemId },
      { stay_id: stayId },
      { anchor: 'check_in' },
      { trip_id: uuidv7() },
      { offset_minutes: 10_081 },
      { offset_minutes: -1 },
      { enabled: 'no' },
      {},
    ];
    for (const patch of patches) {
      expect(await pushOne(alice, op('reminders', id, 'update', 1, patch))).toMatchObject({
        status: 'rejected',
        code: 'SYNC_MUTATION_INVALID',
      });
    }
    expect(await getReminder(id)).toMatchObject({ offsetMinutes: 180, version: 1 });
  });

  it('returns 401 without a token', async () => {
    const { tripId, itemId } = await setupTrip(alice);
    expect(
      (await push(app, undefined, [createReminder(tripId, uuidv7(), { item_id: itemId })]))
        .statusCode,
    ).toBe(401);
  });

  it('rejects a reminder on a deleted trip', async () => {
    const { tripId, itemId } = await setupTrip(alice);
    await pushOne(alice, op('trips', tripId, 'delete', 1));
    expect(
      await pushOne(alice, createReminder(tripId, uuidv7(), { item_id: itemId })),
    ).toMatchObject({ status: 'rejected', code: 'SYNC_ENTITY_NOT_FOUND' });
  });
});

describe('reminders push: update, replay, conflict, delete', () => {
  it('updates offset and enabled independently and bumps the version', async () => {
    const { tripId, itemId } = await setupTrip(alice);
    const id = uuidv7();
    await pushOne(alice, createReminder(tripId, id, { item_id: itemId }));
    expect(
      await pushOne(alice, op('reminders', id, 'update', 1, { offset_minutes: 60 })),
    ).toMatchObject({ status: 'applied', version: 2 });
    expect(
      await pushOne(alice, op('reminders', id, 'update', 2, { enabled: false })),
    ).toMatchObject({ status: 'applied', version: 3 });
    expect(await getReminder(id)).toMatchObject({
      offsetMinutes: 60,
      enabled: false,
      anchor: 'start',
      version: 3,
    });
  });

  it('replaying the same mutation id returns the stored result without a second apply', async () => {
    const { tripId, itemId } = await setupTrip(alice);
    const mutation = createReminder(tripId, uuidv7(), { item_id: itemId });
    const first = await pushOne(alice, mutation);
    const seqAfterFirst = await lastSeq(alice.userId);
    expect(await pushOne(alice, mutation)).toEqual(first);
    expect(await lastSeq(alice.userId)).toBe(seqAfterFirst);
  });

  it('treats a create for an existing id (lost ledger entry) as an applied replay', async () => {
    const { tripId, itemId } = await setupTrip(alice);
    const id = uuidv7();
    await pushOne(alice, createReminder(tripId, id, { item_id: itemId, offset_minutes: 30 }));
    expect(
      await pushOne(alice, createReminder(tripId, id, { item_id: itemId, offset_minutes: 90 })),
    ).toMatchObject({ status: 'applied', version: 1 });
    expect((await getReminder(id))?.offsetMinutes).toBe(30);
  });

  it('returns a conflict with the current row for a stale base version', async () => {
    const { tripId, itemId } = await setupTrip(alice);
    const id = uuidv7();
    await pushOne(alice, createReminder(tripId, id, { item_id: itemId }));
    await pushOne(alice, op('reminders', id, 'update', 1, { offset_minutes: 45 }));
    const result = await pushOne(alice, op('reminders', id, 'update', 1, { enabled: false }));
    expect(result).toMatchObject({
      status: 'conflict',
      current: { id, offset_minutes: 45, enabled: true, version: 2 },
    });
    expect(await getReminder(id)).toMatchObject({ offsetMinutes: 45, enabled: true, version: 2 });
    // The client rebases the untouched `enabled` field on the new version.
    expect(
      await pushOne(alice, op('reminders', id, 'update', 2, { enabled: false })),
    ).toMatchObject({ status: 'applied', version: 3 });
  });

  it('soft-deletes, treats a repeated delete as applied and conflicts on editing the tombstone', async () => {
    const { tripId, itemId } = await setupTrip(alice);
    const id = uuidv7();
    await pushOne(alice, createReminder(tripId, id, { item_id: itemId }));
    expect(await pushOne(alice, op('reminders', id, 'delete', 1))).toMatchObject({
      status: 'applied',
      version: 2,
    });
    expect((await getReminder(id))?.deletedAt).toBeInstanceOf(Date);
    expect(await pushOne(alice, op('reminders', id, 'delete', 1))).toMatchObject({
      status: 'applied',
      version: 2,
    });
    expect(
      await pushOne(alice, op('reminders', id, 'update', 2, { offset_minutes: 5 })),
    ).toMatchObject({
      status: 'conflict',
      current: { id, deleted_at: expect.any(String) },
    });
  });
});

describe('reminders ownership', () => {
  it('rejects another user creating a reminder on my trip or targets', async () => {
    const { tripId, itemId, stayId } = await setupTrip(alice);
    const bobTrip = uuidv7();
    await pushOne(bob, createTrip(bobTrip));
    const targets: Array<Record<string, unknown>> = [
      { item_id: itemId },
      { stay_id: stayId, anchor: 'check_in' },
    ];
    for (const target of targets) {
      // My trip with my target, and his own trip with my target id: both are "not found".
      for (const trip of [tripId, bobTrip]) {
        const id = uuidv7();
        expect(await pushOne(bob, createReminder(trip, id, target))).toMatchObject({
          status: 'rejected',
          code: 'SYNC_ENTITY_NOT_FOUND',
        });
        expect(await getReminder(id)).toBeUndefined();
      }
    }
  });

  it('never updates, deletes or reveals another user’s reminder', async () => {
    const { tripId, itemId } = await setupTrip(alice);
    const id = uuidv7();
    await pushOne(alice, createReminder(tripId, id, { item_id: itemId }));
    const unknown = uuidv7();
    for (const kind of ['update', 'delete'] as const) {
      const mk = (target: string) =>
        op('reminders', target, kind, 1, kind === 'update' ? { offset_minutes: 1 } : {});
      const foreign = await pushOne(bob, mk(id));
      expect(foreign).toMatchObject({ status: 'rejected', code: 'SYNC_ENTITY_NOT_FOUND' });
      expect(foreign).toEqual(await pushOne(bob, mk(unknown)));
    }
    expect(await getReminder(id)).toMatchObject({
      offsetMinutes: 180,
      version: 1,
      deletedAt: null,
    });
    expect((await pull(app, bob.token)).json()).toEqual({
      changes: [],
      nextCursor: 0,
      hasMore: false,
    });
  });

  it('rejects a target that belongs to another of my trips', async () => {
    const { itemId, stayId } = await setupTrip(alice);
    const otherTrip = uuidv7();
    await pushOne(alice, createTrip(otherTrip));
    for (const target of [{ item_id: itemId }, { stay_id: stayId, anchor: 'check_out' }]) {
      const id = uuidv7();
      expect(await pushOne(alice, createReminder(otherTrip, id, target))).toMatchObject({
        status: 'rejected',
        code: 'SYNC_ENTITY_NOT_FOUND',
      });
      expect(await getReminder(id)).toBeUndefined();
    }
  });

  it('rejects a target id that does not exist at all', async () => {
    const { tripId } = await setupTrip(alice);
    for (const target of [{ item_id: uuidv7() }, { stay_id: uuidv7(), anchor: 'check_in' }]) {
      expect(await pushOne(alice, createReminder(tripId, uuidv7(), target))).toMatchObject({
        status: 'rejected',
        code: 'SYNC_ENTITY_NOT_FOUND',
      });
    }
  });
});

describe('reminders with already-deleted targets', () => {
  it('stores a reminder on a deleted item or stay as a tombstone', async () => {
    const { tripId, itemId, stayId } = await setupTrip(alice);
    await pushOne(alice, op('itinerary_items', itemId, 'delete', 1));
    await pushOne(alice, op('stays', stayId, 'delete', 1));
    const onItem = uuidv7();
    const onStay = uuidv7();
    expect(await pushOne(alice, createReminder(tripId, onItem, { item_id: itemId }))).toMatchObject(
      { status: 'applied', version: 1 },
    );
    expect(
      await pushOne(alice, createReminder(tripId, onStay, { stay_id: stayId, anchor: 'check_in' })),
    ).toMatchObject({ status: 'applied' });
    expect((await getReminder(onItem))?.deletedAt).toBeInstanceOf(Date);
    expect((await getReminder(onStay))?.deletedAt).toBeInstanceOf(Date);
    // The device pulls the tombstone, so its local copy disappears too.
    const { changes } = (await pull(app, alice.token, '?cursor=7')).json();
    const rows = changes.filter((c: { entity: string }) => c.entity === 'reminders');
    expect(rows).toHaveLength(2);
    for (const c of rows) expect(c.row.deleted_at).toEqual(expect.any(String));
  });
});

describe('reminders cascades', () => {
  it('deleting an item tombstones its reminders with their own version and a later server_seq', async () => {
    const { tripId, itemId, stayId } = await setupTrip(alice);
    const onItem = uuidv7();
    const onStay = uuidv7();
    await pushOne(alice, createReminder(tripId, onItem, { item_id: itemId }));
    await pushOne(alice, createReminder(tripId, onStay, { stay_id: stayId, anchor: 'check_in' }));
    const result = await pushOne(alice, op('itinerary_items', itemId, 'delete', 1));
    expect(result).toMatchObject({ status: 'applied', serverSeq: 8 });
    expect(await getReminder(onItem)).toMatchObject({ version: 2, serverSeq: 9 });
    expect((await getReminder(onItem))?.deletedAt).toBeInstanceOf(Date);
    expect(await getReminder(onStay)).toMatchObject({ version: 1, deletedAt: null });

    const { changes } = (await pull(app, alice.token, '?cursor=7')).json();
    expect(changes.map((c: { entity: string }) => c.entity)).toEqual([
      'itinerary_items',
      'reminders',
    ]);
    expect(changes[1].row.deleted_at).toEqual(expect.any(String));
  });

  it('deleting a stay tombstones both its check-in and check-out reminders', async () => {
    const { tripId, itemId, stayId } = await setupTrip(alice);
    const a = uuidv7();
    const b = uuidv7();
    const onItem = uuidv7();
    await pushOne(alice, createReminder(tripId, a, { stay_id: stayId, anchor: 'check_in' }));
    await pushOne(alice, createReminder(tripId, b, { stay_id: stayId, anchor: 'check_out' }));
    await pushOne(alice, createReminder(tripId, onItem, { item_id: itemId }));
    await pushOne(alice, op('stays', stayId, 'delete', 1));
    for (const id of [a, b]) {
      expect(await getReminder(id)).toMatchObject({ version: 2 });
      expect((await getReminder(id))?.deletedAt).toBeInstanceOf(Date);
    }
    expect(await getReminder(onItem)).toMatchObject({ version: 1, deletedAt: null });
  });

  it('deleting the trip tombstones item and stay reminders', async () => {
    const { tripId, itemId, stayId } = await setupTrip(alice);
    const ids = [uuidv7(), uuidv7(), uuidv7()];
    await pushOne(alice, createReminder(tripId, ids[0], { item_id: itemId }));
    await pushOne(alice, createReminder(tripId, ids[1], { stay_id: stayId, anchor: 'check_in' }));
    await pushOne(alice, createReminder(tripId, ids[2], { stay_id: stayId, anchor: 'check_out' }));
    const before = await lastSeq(alice.userId);
    expect(await pushOne(alice, op('trips', tripId, 'delete', 1))).toMatchObject({
      status: 'applied',
    });
    for (const id of ids) {
      const row = await getReminder(id);
      expect(row?.deletedAt).toBeInstanceOf(Date);
      expect(row?.serverSeq).toBeGreaterThan(before);
    }
    const { changes } = (await pull(app, alice.token, `?cursor=${before}`)).json();
    const tombstones = changes.filter(
      (c: { entity: string; row: { deleted_at: string | null } }) =>
        c.entity === 'reminders' && c.row.deleted_at !== null,
    );
    expect(tombstones).toHaveLength(3);
  });

  it('removing a day leaves the reminders of its items live', async () => {
    const { tripId, dayId, itemId } = await setupTrip(alice);
    const id = uuidv7();
    await pushOne(alice, createReminder(tripId, id, { item_id: itemId }));
    expect(await pushOne(alice, op('trip_days', dayId, 'delete', 1))).toMatchObject({
      status: 'applied',
    });
    expect(await getReminder(id)).toMatchObject({ itemId, version: 1, deletedAt: null });
  });
});

describe('reminders in pull', () => {
  it('lists reminders after their parents in server_seq order and pages with the cursor', async () => {
    const { tripId, itemId } = await setupTrip(alice);
    const id = uuidv7();
    await pushOne(alice, createReminder(tripId, id, { item_id: itemId }));
    const { changes } = (await pull(app, alice.token)).json();
    expect(changes.map((c: { entity: string }) => c.entity)).toEqual([
      'trips',
      'destinations',
      'trip_days',
      'itinerary_items',
      'stays',
      'reminders',
    ]);
    const first = (await pull(app, alice.token, '?limit=5')).json();
    expect(first.hasMore).toBe(true);
    const second = (await pull(app, alice.token, `?cursor=${first.nextCursor}&limit=5`)).json();
    expect(second.hasMore).toBe(false);
    expect(second.changes[0]).toMatchObject({
      entity: 'reminders',
      serverSeq: 6,
      row: { id },
    });
  });
});
