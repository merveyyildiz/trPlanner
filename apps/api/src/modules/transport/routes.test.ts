import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SYNC_ENTITIES_PUSH_ORDER } from '@trplanner/shared';
import { buildApp } from '../../app.js';
import { getDb } from '../../db/client.js';
import { itineraryItems, stays, transport, userSyncState } from '../../db/schema.js';
import { uuidv7 } from '../../lib/uuid.js';
import {
  cleanDb,
  createDay,
  createDestination,
  createItem,
  createStay,
  createTransport,
  createTrip,
  makeMutation,
  pull,
  push,
  registerUser,
  type App,
  type TestUser,
} from '../../test/helpers.js';

// Transport details sync through POST /v1/sync/push and GET /v1/sync/pull as the entity
// `transport` (ADR 0018); there are no REST routes, so these are the endpoint tests.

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

async function getTransport(id: string) {
  const [row] = await getDb().select().from(transport).where(eq(transport.id, id));
  return row;
}

async function getItem(id: string) {
  const [row] = await getDb().select().from(itineraryItems).where(eq(itineraryItems.id, id));
  return row;
}

interface Setup {
  tripId: string;
  dayId: string;
  itemId: string;
}

// Trip (seq 1), destination (2), day (3), transport item (4). The detail row is NOT created so
// each test decides how.
async function setupTripWithTransportItem(user: TestUser): Promise<Setup> {
  const tripId = uuidv7();
  const dayId = uuidv7();
  const itemId = uuidv7();
  const res = await push(app, user.token, [
    createTrip(tripId, { start_date: '2026-05-10', end_date: '2026-05-12' }),
    createDestination(tripId),
    createDay(tripId, '2026-05-10', dayId),
    createItem(tripId, dayId, itemId, {
      kind: 'transport',
      title: 'TK1035 Istanbul to Budapest',
      start_local: '2026-05-10T22:30',
      start_tz: 'Europe/Istanbul',
      end_local: '2026-05-10T23:10',
      end_tz: 'Europe/Budapest',
    }),
  ]);
  expect(res.json().results.map((r: { status: string }) => r.status)).toEqual([
    'applied',
    'applied',
    'applied',
    'applied',
  ]);
  return { tripId, dayId, itemId };
}

describe('transport push: create', () => {
  it('creates a detail row with defaults, version 1 and the next server_seq', async () => {
    const { tripId, itemId } = await setupTripWithTransportItem(alice);
    const result = await pushOne(alice, createTransport(tripId, itemId));
    expect(result).toEqual({ status: 'applied', version: 1, serverSeq: 5 });
    expect(await getTransport(itemId)).toMatchObject({
      id: itemId,
      userId: alice.userId,
      tripId,
      mode: 'flight',
      carrier: null,
      fromCode: null,
      deletedAt: null,
      version: 1,
    });
  });

  it('stores every field and returns it on pull in snake_case without user_id', async () => {
    const { tripId, itemId } = await setupTripWithTransportItem(alice);
    const result = await pushOne(
      alice,
      createTransport(tripId, itemId, {
        carrier: 'Turkish Airlines',
        number: 'TK1035',
        from_name: 'Istanbul Airport',
        to_name: 'Budapest Ferenc Liszt',
        from_code: 'IST',
        to_code: 'BUD',
        terminal: '1',
        gate: 'F4',
        platform: '3',
        coach: '12',
        seat: '14C',
        travel_class: 'Economy',
      }),
    );
    expect(result).toMatchObject({ status: 'applied' });

    const { changes } = (await pull(app, alice.token)).json();
    const change = changes.find((c: { entity: string }) => c.entity === 'transport');
    expect(change.row).toEqual({
      id: itemId,
      trip_id: tripId,
      mode: 'flight',
      carrier: 'Turkish Airlines',
      number: 'TK1035',
      from_name: 'Istanbul Airport',
      to_name: 'Budapest Ferenc Liszt',
      from_code: 'IST',
      to_code: 'BUD',
      terminal: '1',
      gate: 'F4',
      platform: '3',
      coach: '12',
      seat: '14C',
      travel_class: 'Economy',
      version: 1,
      server_seq: 5,
      created_at: expect.any(String),
      updated_at: expect.any(String),
      deleted_at: null,
    });
  });

  it('accepts any field for any mode (server validation is mode-independent)', async () => {
    const { tripId, itemId } = await setupTripWithTransportItem(alice);
    const result = await pushOne(
      alice,
      createTransport(tripId, itemId, { mode: 'bus', platform: '9', terminal: 'T2', coach: 'B' }),
    );
    expect(result).toMatchObject({ status: 'applied' });
    expect(await getTransport(itemId)).toMatchObject({ mode: 'bus', platform: '9' });
  });

  it('accepts a detail created in the same batch as its item', async () => {
    const tripId = uuidv7();
    const itemId = uuidv7();
    const res = await push(app, alice.token, [
      createTrip(tripId),
      createItem(tripId, null, itemId, { kind: 'transport', title: 'Train' }),
      createTransport(tripId, itemId, { mode: 'train' }),
    ]);
    expect(res.json().results.map((r: { status: string }) => r.status)).toEqual([
      'applied',
      'applied',
      'applied',
    ]);
    expect(await getTransport(itemId)).toMatchObject({ mode: 'train' });
  });

  it('stores a detail for an already-deleted item as a tombstone', async () => {
    const { tripId, itemId } = await setupTripWithTransportItem(alice);
    await pushOne(
      alice,
      makeMutation({
        entity: 'itinerary_items',
        entityId: itemId,
        op: 'delete',
        baseVersion: 1,
        patch: {},
      }),
    );
    expect(await pushOne(alice, createTransport(tripId, itemId))).toMatchObject({
      status: 'applied',
    });
    expect((await getTransport(itemId))?.deletedAt).toBeInstanceOf(Date);
  });
});

describe('transport push: validation and rules', () => {
  const rejected = { status: 'rejected', code: 'SYNC_MUTATION_INVALID' };

  it.each([
    ['an unknown mode', { mode: 'teleport' }],
    ['a lowercase code', { from_code: 'ist' }],
    ['a one-character code', { to_code: 'B' }],
    ['a code longer than 8', { from_code: 'ABCDEFGHI' }],
    ['a too long seat', { seat: 'x'.repeat(51) }],
    ['an unknown field', { notes: 'hello' }],
    ['a smuggled user_id', { user_id: uuidv7() }],
    ['a smuggled departure time', { depart_local: '2026-05-10T22:30' }],
  ])('rejects %s', async (_label, patch) => {
    const { tripId, itemId } = await setupTripWithTransportItem(alice);
    const result = await pushOne(alice, createTransport(tripId, itemId, patch));
    expect(result).toMatchObject(rejected);
    expect(await getTransport(itemId)).toBeUndefined();
  });

  it('rejects a create without a mode', async () => {
    const { tripId, itemId } = await setupTripWithTransportItem(alice);
    const mutation = createTransport(tripId, itemId);
    delete mutation.patch['mode'];
    expect(await pushOne(alice, mutation)).toMatchObject(rejected);
  });

  it('rejects a detail whose item is not of kind transport', async () => {
    const { tripId, dayId } = await setupTripWithTransportItem(alice);
    const activityId = uuidv7();
    await pushOne(alice, createItem(tripId, dayId, activityId, { kind: 'activity' }));
    const result = await pushOne(alice, createTransport(tripId, activityId));
    expect(result).toMatchObject(rejected);
    expect(await getTransport(activityId)).toBeUndefined();
  });

  it('rejects a detail for an item that does not exist', async () => {
    const { tripId } = await setupTripWithTransportItem(alice);
    expect(await pushOne(alice, createTransport(tripId, uuidv7()))).toMatchObject({
      status: 'rejected',
      code: 'SYNC_ENTITY_NOT_FOUND',
    });
  });

  it('rejects an update that sends an invalid value or nothing', async () => {
    const { tripId, itemId } = await setupTripWithTransportItem(alice);
    await pushOne(alice, createTransport(tripId, itemId));
    const update = (patch: Record<string, unknown>) =>
      makeMutation({
        entity: 'transport',
        entityId: itemId,
        op: 'update',
        baseVersion: 1,
        patch,
      });
    expect(await pushOne(alice, update({ mode: 'nope' }))).toMatchObject(rejected);
    expect(await pushOne(alice, update({}))).toMatchObject(rejected);
    expect(await pushOne(alice, update({ trip_id: uuidv7() }))).toMatchObject(rejected);
  });

  it('returns 401 without a token and 400 for a malformed entity id', async () => {
    const { tripId, itemId } = await setupTripWithTransportItem(alice);
    expect((await push(app, undefined, [createTransport(tripId, itemId)])).statusCode).toBe(401);
    const res = await push(app, alice.token, [
      { ...createTransport(tripId, itemId), entityId: 'not-a-uuid' },
    ]);
    expect(res.statusCode).toBe(400);
  });
});

describe('transport push: update, replay, conflict, delete', () => {
  it('updates fields, bumps the version and keeps untouched fields', async () => {
    const { tripId, itemId } = await setupTripWithTransportItem(alice);
    await pushOne(alice, createTransport(tripId, itemId, { seat: '14C', carrier: 'TK' }));
    const result = await pushOne(
      alice,
      makeMutation({
        entity: 'transport',
        entityId: itemId,
        op: 'update',
        baseVersion: 1,
        patch: { seat: '15A', gate: null },
      }),
    );
    expect(result).toMatchObject({ status: 'applied', version: 2 });
    expect(await getTransport(itemId)).toMatchObject({ seat: '15A', carrier: 'TK', version: 2 });
  });

  it('replaying the same mutation id returns the stored result without a second apply', async () => {
    const { tripId, itemId } = await setupTripWithTransportItem(alice);
    const mutation = createTransport(tripId, itemId, { seat: '14C' });
    const first = await pushOne(alice, mutation);
    const seqAfterFirst = await lastSeq(alice.userId);
    const second = await pushOne(alice, mutation);
    expect(second).toEqual(first);
    expect(await lastSeq(alice.userId)).toBe(seqAfterFirst);
    expect(await getTransport(itemId)).toMatchObject({ version: 1 });
  });

  it('treats a create for an existing id (lost ledger entry) as an applied replay', async () => {
    const { tripId, itemId } = await setupTripWithTransportItem(alice);
    await pushOne(alice, createTransport(tripId, itemId, { seat: '14C' }));
    const again = await pushOne(alice, createTransport(tripId, itemId, { seat: '99Z' }));
    expect(again).toMatchObject({ status: 'applied', version: 1 });
    expect(await getTransport(itemId)).toMatchObject({ seat: '14C' });
  });

  it('returns a conflict with the current wire row for a stale base version', async () => {
    const { tripId, itemId } = await setupTripWithTransportItem(alice);
    await pushOne(alice, createTransport(tripId, itemId, { seat: '14C' }));
    const edit = (baseVersion: number, seat: string) =>
      makeMutation({
        entity: 'transport',
        entityId: itemId,
        op: 'update',
        baseVersion,
        patch: { seat },
      });
    await pushOne(alice, edit(1, '15A'));
    const result = await pushOne(alice, edit(1, '16B'));
    expect(result).toMatchObject({
      status: 'conflict',
      current: { id: itemId, seat: '15A', version: 2, trip_id: tripId },
    });
    expect(await getTransport(itemId)).toMatchObject({ seat: '15A', version: 2 });
  });

  it('soft-deletes, treats a repeated delete as applied and conflicts on editing the tombstone', async () => {
    const { tripId, itemId } = await setupTripWithTransportItem(alice);
    await pushOne(alice, createTransport(tripId, itemId));
    const del = () =>
      makeMutation({
        entity: 'transport',
        entityId: itemId,
        op: 'delete',
        baseVersion: 1,
        patch: {},
      });
    expect(await pushOne(alice, del())).toMatchObject({ status: 'applied', version: 2 });
    expect((await getTransport(itemId))?.deletedAt).toBeInstanceOf(Date);
    expect(await pushOne(alice, del())).toMatchObject({ status: 'applied', version: 2 });

    const edit = makeMutation({
      entity: 'transport',
      entityId: itemId,
      op: 'update',
      baseVersion: 2,
      patch: { seat: '1A' },
    });
    expect(await pushOne(alice, edit)).toMatchObject({
      status: 'conflict',
      current: { id: itemId, deleted_at: expect.any(String) },
    });
  });
});

describe('transport ownership', () => {
  it('rejects another user creating a detail for my item (own trip id or mine)', async () => {
    const { tripId, itemId } = await setupTripWithTransportItem(alice);
    const bobTrip = uuidv7();
    await pushOne(bob, createTrip(bobTrip));
    for (const trip of [tripId, bobTrip]) {
      expect(await pushOne(bob, createTransport(trip, itemId))).toMatchObject({
        status: 'rejected',
        code: 'SYNC_ENTITY_NOT_FOUND',
      });
    }
    expect(await getTransport(itemId)).toBeUndefined();
  });

  it('never updates, deletes or reveals another user’s detail', async () => {
    const { tripId, itemId } = await setupTripWithTransportItem(alice);
    await pushOne(alice, createTransport(tripId, itemId, { seat: '14C' }));

    const unknown = uuidv7();
    for (const op of ['update', 'delete'] as const) {
      const mk = (id: string) =>
        makeMutation({
          entity: 'transport',
          entityId: id,
          op,
          baseVersion: 1,
          patch: op === 'update' ? { seat: 'hack' } : {},
        });
      const foreign = await pushOne(bob, mk(itemId));
      expect(foreign).toMatchObject({ status: 'rejected', code: 'SYNC_ENTITY_NOT_FOUND' });
      expect(foreign).toEqual(await pushOne(bob, mk(unknown)));
    }
    expect(await getTransport(itemId)).toMatchObject({ seat: '14C', version: 1, deletedAt: null });
    expect((await pull(app, bob.token)).json()).toEqual({
      changes: [],
      nextCursor: 0,
      hasMore: false,
    });
  });

  it('rejects a detail that names another of my trips than its item belongs to', async () => {
    const { itemId } = await setupTripWithTransportItem(alice);
    const otherTrip = uuidv7();
    await pushOne(alice, createTrip(otherTrip));
    expect(await pushOne(alice, createTransport(otherTrip, itemId))).toMatchObject({
      status: 'rejected',
      code: 'SYNC_ENTITY_NOT_FOUND',
    });
    expect(await getTransport(itemId)).toBeUndefined();
  });
});

describe('transport cascades', () => {
  it('deleting the item tombstones its detail with its own version and a later server_seq', async () => {
    const { tripId, itemId } = await setupTripWithTransportItem(alice);
    await pushOne(alice, createTransport(tripId, itemId));
    const result = await pushOne(
      alice,
      makeMutation({
        entity: 'itinerary_items',
        entityId: itemId,
        op: 'delete',
        baseVersion: 1,
        patch: {},
      }),
    );
    expect(result).toMatchObject({ status: 'applied', serverSeq: 6 });
    expect(await getTransport(itemId)).toMatchObject({ version: 2, serverSeq: 7 });
    expect((await getTransport(itemId))?.deletedAt).toBeInstanceOf(Date);

    const { changes } = (await pull(app, alice.token, '?cursor=5')).json();
    expect(changes.map((c: { entity: string }) => c.entity)).toEqual([
      'itinerary_items',
      'transport',
    ]);
    expect(changes[1].row.deleted_at).toEqual(expect.any(String));
  });

  it('deleting an item without a detail works as before', async () => {
    const { itemId } = await setupTripWithTransportItem(alice);
    expect(
      await pushOne(
        alice,
        makeMutation({
          entity: 'itinerary_items',
          entityId: itemId,
          op: 'delete',
          baseVersion: 1,
          patch: {},
        }),
      ),
    ).toMatchObject({ status: 'applied' });
    expect(await getTransport(itemId)).toBeUndefined();
  });

  it('deleting the trip tombstones its stays, items and transport details', async () => {
    const { tripId, itemId } = await setupTripWithTransportItem(alice);
    await pushOne(alice, createTransport(tripId, itemId));
    const stayId = uuidv7();
    await pushOne(alice, createStay(tripId, stayId));
    const result = await pushOne(
      alice,
      makeMutation({ entity: 'trips', entityId: tripId, op: 'delete', baseVersion: 1, patch: {} }),
    );
    expect(result).toMatchObject({ status: 'applied' });
    expect((await getTransport(itemId))?.deletedAt).toBeInstanceOf(Date);
    expect((await getItem(itemId))?.deletedAt).toBeInstanceOf(Date);
    const [stay] = await getDb().select().from(stays).where(eq(stays.id, stayId));
    expect(stay?.deletedAt).toBeInstanceOf(Date);
    expect(stay?.version).toBe(2);
  });

  // The device sends a trip delete as ONE mutation and relies on this cascade for every child
  // (a separate child delete would apply even when the trip delete conflicts).
  it('a trip delete reaches a device as tombstones for every child type, each above the old cursor', async () => {
    const { tripId, itemId } = await setupTripWithTransportItem(alice);
    await pushOne(alice, createTransport(tripId, itemId));
    await pushOne(alice, createStay(tripId, uuidv7()));
    const before = (await pull(app, alice.token, '?cursor=0')).json();
    const cursor = before.nextCursor as number;

    await pushOne(
      alice,
      makeMutation({ entity: 'trips', entityId: tripId, op: 'delete', baseVersion: 1, patch: {} }),
    );

    const { changes } = (await pull(app, alice.token, `?cursor=${cursor}`)).json();
    const entities = (changes as { entity: string }[]).map((c) => c.entity).sort();
    expect(entities).toEqual(
      ['destinations', 'itinerary_items', 'stays', 'transport', 'trip_days', 'trips'].sort(),
    );
    for (const change of changes as { row: { deleted_at: string | null; version: number } }[]) {
      expect(change.row.deleted_at).toEqual(expect.any(String));
      expect(change.row.version).toBe(2);
    }
  });

  it('removing a day moves its transport item to ideas and keeps the detail and stays alive', async () => {
    const { tripId, dayId, itemId } = await setupTripWithTransportItem(alice);
    await pushOne(alice, createTransport(tripId, itemId));
    const stayId = uuidv7();
    await pushOne(alice, createStay(tripId, stayId));
    expect(
      await pushOne(
        alice,
        makeMutation({
          entity: 'trip_days',
          entityId: dayId,
          op: 'delete',
          baseVersion: 1,
          patch: {},
        }),
      ),
    ).toMatchObject({ status: 'applied' });
    expect(await getItem(itemId)).toMatchObject({ dayId: null, deletedAt: null });
    expect(await getTransport(itemId)).toMatchObject({ deletedAt: null, version: 1 });
    const [stay] = await getDb().select().from(stays).where(eq(stays.id, stayId));
    expect(stay).toMatchObject({ deletedAt: null, version: 1 });
  });
});

describe('transport and stays in pull', () => {
  it('lists both entities in server_seq order, parents before children', async () => {
    const { tripId, itemId } = await setupTripWithTransportItem(alice);
    const stayId = uuidv7();
    await pushOne(alice, createStay(tripId, stayId));
    await pushOne(alice, createTransport(tripId, itemId));
    const { changes } = (await pull(app, alice.token)).json();
    expect(changes.map((c: { entity: string }) => c.entity)).toEqual([
      'trips',
      'destinations',
      'trip_days',
      'itinerary_items',
      'stays',
      'transport',
    ]);
    const seqs = changes.map((c: { serverSeq: number }) => c.serverSeq);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    expect(SYNC_ENTITIES_PUSH_ORDER.indexOf('transport')).toBeGreaterThan(
      SYNC_ENTITIES_PUSH_ORDER.indexOf('itinerary_items'),
    );
  });

  it('delivers a child on a later page than its parent item', async () => {
    const { tripId, itemId } = await setupTripWithTransportItem(alice);
    await pushOne(alice, createTransport(tripId, itemId));

    // seqs: trip 1, destination 2, day 3, item 4, transport 5. limit 4 ends exactly on the item.
    const first = (await pull(app, alice.token, '?limit=4')).json();
    expect(first.hasMore).toBe(true);
    expect(first.changes.at(-1)).toMatchObject({ entity: 'itinerary_items', row: { id: itemId } });
    expect(first.changes.some((c: { entity: string }) => c.entity === 'transport')).toBe(false);

    const second = (await pull(app, alice.token, `?cursor=${first.nextCursor}&limit=4`)).json();
    expect(second.hasMore).toBe(false);
    expect(second.changes).toHaveLength(1);
    expect(second.changes[0]).toMatchObject({ entity: 'transport', row: { id: itemId } });
  });

  it('with one row per page every child still arrives after its parent and nothing repeats', async () => {
    const { tripId, itemId } = await setupTripWithTransportItem(alice);
    await pushOne(alice, createTransport(tripId, itemId));
    await pushOne(alice, createStay(tripId));

    const seen: string[] = [];
    let cursor = 0;
    for (let guard = 0; guard < 20; guard += 1) {
      const page = (await pull(app, alice.token, `?cursor=${cursor}&limit=1`)).json();
      for (const change of page.changes) seen.push(`${change.entity}:${change.row.id}`);
      cursor = page.nextCursor;
      if (!page.hasMore) break;
    }
    expect(seen).toHaveLength(6);
    expect(new Set(seen).size).toBe(6);
    expect(seen.indexOf(`itinerary_items:${itemId}`)).toBeLessThan(
      seen.indexOf(`transport:${itemId}`),
    );
  });
});
