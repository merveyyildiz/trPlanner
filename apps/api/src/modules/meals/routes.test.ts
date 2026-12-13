import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import { getDb } from '../../db/client.js';
import { itineraryItems, mealDetails, userSyncState } from '../../db/schema.js';
import { uuidv7 } from '../../lib/uuid.js';
import {
  cleanDb,
  createDay,
  createDestination,
  createItem,
  createMealDetails,
  createTrip,
  makeMutation,
  pull,
  push,
  registerUser,
  type App,
  type TestUser,
} from '../../test/helpers.js';

// Meal details sync through POST /v1/sync/push and GET /v1/sync/pull as the entity `meal_details`
// (ADR 0018); there are no REST routes, so these are the endpoint tests.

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

async function getMeal(id: string) {
  const [row] = await getDb().select().from(mealDetails).where(eq(mealDetails.id, id));
  return row;
}

interface Setup {
  tripId: string;
  dayId: string;
  itemId: string;
}

// Trip (seq 1), destination (2), day (3), meal item (4). The detail row is NOT created.
async function setupTripWithMealItem(user: TestUser, kind = 'meal'): Promise<Setup> {
  const tripId = uuidv7();
  const dayId = uuidv7();
  const itemId = uuidv7();
  const res = await push(app, user.token, [
    createTrip(tripId, { start_date: '2026-05-10', end_date: '2026-05-12' }),
    createDestination(tripId),
    createDay(tripId, '2026-05-10', dayId),
    createItem(tripId, dayId, itemId, {
      kind,
      title: 'Cafe Central',
      start_local: '2026-05-10T19:30',
      start_tz: 'Europe/Budapest',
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

const deleteItem = (itemId: string, baseVersion = 1) =>
  makeMutation({
    entity: 'itinerary_items',
    entityId: itemId,
    op: 'delete',
    baseVersion,
    patch: {},
  });

describe('meal_details push: create', () => {
  it('creates a detail with null defaults, version 1 and the next server_seq', async () => {
    const { tripId, itemId } = await setupTripWithMealItem(alice);
    const result = await pushOne(alice, createMealDetails(tripId, itemId));
    expect(result).toEqual({ status: 'applied', version: 1, serverSeq: 5 });
    expect(await getMeal(itemId)).toMatchObject({
      id: itemId,
      userId: alice.userId,
      tripId,
      mealType: null,
      partySize: null,
      website: null,
      deletedAt: null,
    });
  });

  it('stores every field and returns it on pull in snake_case without user_id', async () => {
    const { tripId, itemId } = await setupTripWithMealItem(alice);
    await pushOne(
      alice,
      createMealDetails(tripId, itemId, {
        meal_type: 'dinner',
        party_size: 4,
        website: 'https://cafe.example/menu',
      }),
    );
    const { changes } = (await pull(app, alice.token)).json();
    const change = changes.find((c: { entity: string }) => c.entity === 'meal_details');
    expect(change.row).toEqual({
      id: itemId,
      trip_id: tripId,
      meal_type: 'dinner',
      party_size: 4,
      website: 'https://cafe.example/menu',
      version: 1,
      server_seq: 5,
      created_at: expect.any(String),
      updated_at: expect.any(String),
      deleted_at: null,
    });
  });

  it('accepts a detail created in the same batch as its item', async () => {
    const tripId = uuidv7();
    const itemId = uuidv7();
    const res = await push(app, alice.token, [
      createTrip(tripId),
      createItem(tripId, null, itemId, { kind: 'meal', title: 'Lunch' }),
      createMealDetails(tripId, itemId, { meal_type: 'lunch' }),
    ]);
    expect(res.json().results.map((r: { status: string }) => r.status)).toEqual([
      'applied',
      'applied',
      'applied',
    ]);
    expect(await getMeal(itemId)).toMatchObject({ mealType: 'lunch' });
  });

  it('stores a detail for an already-deleted item as a tombstone', async () => {
    const { tripId, itemId } = await setupTripWithMealItem(alice);
    await pushOne(alice, deleteItem(itemId));
    expect(await pushOne(alice, createMealDetails(tripId, itemId))).toMatchObject({
      status: 'applied',
    });
    expect((await getMeal(itemId))?.deletedAt).toBeInstanceOf(Date);
  });
});

describe('meal_details push: validation and rules', () => {
  it.each([
    ['unknown meal type', { meal_type: 'tea' }],
    ['party size 0', { party_size: 0 }],
    ['party size 31', { party_size: 31 }],
    ['fractional party size', { party_size: 2.5 }],
    ['ftp website', { website: 'ftp://cafe.example' }],
    ['non-url website', { website: 'cafe' }],
    ['unknown field', { time: '19:30' }],
  ])('rejects %s', async (_name, patch) => {
    const { tripId, itemId } = await setupTripWithMealItem(alice);
    expect(await pushOne(alice, createMealDetails(tripId, itemId, patch))).toMatchObject({
      status: 'rejected',
      code: 'SYNC_MUTATION_INVALID',
    });
    expect(await getMeal(itemId)).toBeUndefined();
  });

  it('accepts the party size boundaries 1 and 30', async () => {
    const { tripId, itemId } = await setupTripWithMealItem(alice);
    expect(
      await pushOne(alice, createMealDetails(tripId, itemId, { party_size: 30 })),
    ).toMatchObject({ status: 'applied' });
    expect(
      await pushOne(
        alice,
        makeMutation({
          entity: 'meal_details',
          entityId: itemId,
          op: 'update',
          baseVersion: 1,
          patch: { party_size: 1 },
        }),
      ),
    ).toMatchObject({ status: 'applied', version: 2 });
  });

  it('accepts a detail whose item is not (or no longer) of kind meal', async () => {
    const { tripId, itemId } = await setupTripWithMealItem(alice, 'activity');
    expect(
      await pushOne(alice, createMealDetails(tripId, itemId, { meal_type: 'lunch' })),
    ).toMatchObject({ status: 'applied', version: 1 });
    expect(await getMeal(itemId)).toMatchObject({ mealType: 'lunch', deletedAt: null });
  });

  it('keeps the meal fields when the item was re-kinded offline before the first push', async () => {
    const tripId = uuidv7();
    const itemId = uuidv7();
    // The device coalesced the item create to kind activity; the detail create is still queued.
    const res = await push(app, alice.token, [
      createTrip(tripId),
      createItem(tripId, null, itemId, { kind: 'activity', title: 'Dinner?' }),
      createMealDetails(tripId, itemId, { meal_type: 'dinner', party_size: 2 }),
    ]);
    expect(res.json().results.map((r: { status: string }) => r.status)).toEqual([
      'applied',
      'applied',
      'applied',
    ]);
    // Back to meal, then a detail edit against the stored version.
    expect(
      await pushOne(
        alice,
        makeMutation({
          entity: 'itinerary_items',
          entityId: itemId,
          op: 'update',
          baseVersion: 1,
          patch: { kind: 'meal' },
        }),
      ),
    ).toMatchObject({ status: 'applied', version: 2 });
    expect(
      await pushOne(
        alice,
        makeMutation({
          entity: 'meal_details',
          entityId: itemId,
          op: 'update',
          baseVersion: 1,
          patch: { party_size: 3 },
        }),
      ),
    ).toMatchObject({ status: 'applied', version: 2 });
    expect(await getMeal(itemId)).toMatchObject({ mealType: 'dinner', partySize: 3 });
  });

  it('stores an uppercase-scheme website with a lowercase scheme', async () => {
    const { tripId, itemId } = await setupTripWithMealItem(alice);
    expect(
      await pushOne(
        alice,
        createMealDetails(tripId, itemId, { website: 'Https://Cafe.example/Menu' }),
      ),
    ).toMatchObject({ status: 'applied' });
    expect((await getMeal(itemId))?.website).toBe('https://Cafe.example/Menu');
  });

  it('rejects a detail for an item that does not exist', async () => {
    const { tripId } = await setupTripWithMealItem(alice);
    expect(await pushOne(alice, createMealDetails(tripId, uuidv7()))).toMatchObject({
      status: 'rejected',
      code: 'SYNC_ENTITY_NOT_FOUND',
    });
  });

  it('rejects an update that changes nothing and returns 401 without a token', async () => {
    const { tripId, itemId } = await setupTripWithMealItem(alice);
    await pushOne(alice, createMealDetails(tripId, itemId));
    const empty = makeMutation({
      entity: 'meal_details',
      entityId: itemId,
      op: 'update',
      baseVersion: 1,
      patch: {},
    });
    expect(await pushOne(alice, empty)).toMatchObject({ status: 'rejected' });
    expect((await push(app, undefined, [empty])).statusCode).toBe(401);
    expect((await pull(app, undefined)).statusCode).toBe(401);
  });
});

describe('meal_details push: update, replay, conflict, delete', () => {
  const edit = (itemId: string, baseVersion: number, patch: Record<string, unknown>) =>
    makeMutation({ entity: 'meal_details', entityId: itemId, op: 'update', baseVersion, patch });

  it('updates fields, clears them with null and keeps untouched fields', async () => {
    const { tripId, itemId } = await setupTripWithMealItem(alice);
    await pushOne(alice, createMealDetails(tripId, itemId, { meal_type: 'brunch', party_size: 2 }));
    expect(await pushOne(alice, edit(itemId, 1, { party_size: 3 }))).toMatchObject({
      status: 'applied',
      version: 2,
    });
    expect(await pushOne(alice, edit(itemId, 2, { meal_type: null }))).toMatchObject({
      status: 'applied',
      version: 3,
    });
    expect(await getMeal(itemId)).toMatchObject({ mealType: null, partySize: 3, version: 3 });
  });

  it('replaying the same mutation id returns the stored result without a second apply', async () => {
    const { tripId, itemId } = await setupTripWithMealItem(alice);
    const mutation = createMealDetails(tripId, itemId, { party_size: 2 });
    const first = await pushOne(alice, mutation);
    const seqAfterFirst = await lastSeq(alice.userId);
    expect(await pushOne(alice, mutation)).toEqual(first);
    expect(await lastSeq(alice.userId)).toBe(seqAfterFirst);
    expect(await getMeal(itemId)).toMatchObject({ version: 1 });
  });

  it('treats a create for an existing id (lost ledger entry) as an applied replay', async () => {
    const { tripId, itemId } = await setupTripWithMealItem(alice);
    await pushOne(alice, createMealDetails(tripId, itemId, { party_size: 2 }));
    const again = await pushOne(alice, createMealDetails(tripId, itemId, { party_size: 9 }));
    expect(again).toMatchObject({ status: 'applied', version: 1 });
    expect(await getMeal(itemId)).toMatchObject({ partySize: 2 });
  });

  it('returns a conflict with the current wire row for a stale base version', async () => {
    const { tripId, itemId } = await setupTripWithMealItem(alice);
    await pushOne(alice, createMealDetails(tripId, itemId, { party_size: 2 }));
    await pushOne(alice, edit(itemId, 1, { party_size: 5 }));
    const result = await pushOne(alice, edit(itemId, 1, { meal_type: 'lunch' }));
    expect(result).toMatchObject({
      status: 'conflict',
      current: { id: itemId, party_size: 5, meal_type: null, version: 2, trip_id: tripId },
    });
    // The server applied nothing from the stale edit; the client merges field by field.
    expect(await getMeal(itemId)).toMatchObject({ mealType: null, partySize: 5, version: 2 });
  });

  it('soft-deletes, treats a repeated delete as applied and conflicts on editing the tombstone', async () => {
    const { tripId, itemId } = await setupTripWithMealItem(alice);
    await pushOne(alice, createMealDetails(tripId, itemId));
    const del = () =>
      makeMutation({
        entity: 'meal_details',
        entityId: itemId,
        op: 'delete',
        baseVersion: 1,
        patch: {},
      });
    expect(await pushOne(alice, del())).toMatchObject({ status: 'applied', version: 2 });
    expect((await getMeal(itemId))?.deletedAt).toBeInstanceOf(Date);
    expect(await pushOne(alice, del())).toMatchObject({ status: 'applied', version: 2 });
    expect(await pushOne(alice, edit(itemId, 2, { party_size: 2 }))).toMatchObject({
      status: 'conflict',
      current: { id: itemId, deleted_at: expect.any(String) },
    });
  });
});

describe('meal_details ownership', () => {
  it('rejects another user creating a detail for my item (my trip id or theirs)', async () => {
    const { tripId, itemId } = await setupTripWithMealItem(alice);
    const bobTrip = uuidv7();
    await pushOne(bob, createTrip(bobTrip));
    for (const trip of [tripId, bobTrip]) {
      expect(await pushOne(bob, createMealDetails(trip, itemId))).toMatchObject({
        status: 'rejected',
        code: 'SYNC_ENTITY_NOT_FOUND',
      });
    }
    expect(await getMeal(itemId)).toBeUndefined();
  });

  it('never updates, deletes or reveals another user’s detail', async () => {
    const { tripId, itemId } = await setupTripWithMealItem(alice);
    await pushOne(alice, createMealDetails(tripId, itemId, { party_size: 2 }));
    const unknown = uuidv7();
    for (const op of ['update', 'delete'] as const) {
      const mk = (id: string) =>
        makeMutation({
          entity: 'meal_details',
          entityId: id,
          op,
          baseVersion: 1,
          patch: op === 'update' ? { party_size: 9 } : {},
        });
      const foreign = await pushOne(bob, mk(itemId));
      expect(foreign).toMatchObject({ status: 'rejected', code: 'SYNC_ENTITY_NOT_FOUND' });
      expect(foreign).toEqual(await pushOne(bob, mk(unknown)));
    }
    expect(await getMeal(itemId)).toMatchObject({ partySize: 2, version: 1, deletedAt: null });
    expect((await pull(app, bob.token)).json()).toEqual({
      changes: [],
      nextCursor: 0,
      hasMore: false,
    });
  });

  it('rejects a detail that names another of my trips than its item belongs to', async () => {
    const { itemId } = await setupTripWithMealItem(alice);
    const otherTrip = uuidv7();
    await pushOne(alice, createTrip(otherTrip));
    expect(await pushOne(alice, createMealDetails(otherTrip, itemId))).toMatchObject({
      status: 'rejected',
      code: 'SYNC_ENTITY_NOT_FOUND',
    });
    expect(await getMeal(itemId)).toBeUndefined();
  });
});

describe('meal_details cascades', () => {
  it('deleting the item tombstones its detail with its own version and a later server_seq', async () => {
    const { tripId, itemId } = await setupTripWithMealItem(alice);
    await pushOne(alice, createMealDetails(tripId, itemId));
    const result = await pushOne(alice, deleteItem(itemId));
    expect(result).toMatchObject({ status: 'applied', serverSeq: 6 });
    expect(await getMeal(itemId)).toMatchObject({ version: 2, serverSeq: 7 });
    expect((await getMeal(itemId))?.deletedAt).toBeInstanceOf(Date);

    const { changes } = (await pull(app, alice.token, '?cursor=5')).json();
    expect(changes.map((c: { entity: string }) => c.entity)).toEqual([
      'itinerary_items',
      'meal_details',
    ]);
    expect(changes[1].row.deleted_at).toEqual(expect.any(String));
  });

  it('deleting a meal item without a detail works as before', async () => {
    const { itemId } = await setupTripWithMealItem(alice);
    expect(await pushOne(alice, deleteItem(itemId))).toMatchObject({ status: 'applied' });
  });

  it('deleting the trip tombstones its meal details', async () => {
    const { tripId, itemId } = await setupTripWithMealItem(alice);
    await pushOne(alice, createMealDetails(tripId, itemId));
    expect(
      await pushOne(
        alice,
        makeMutation({
          entity: 'trips',
          entityId: tripId,
          op: 'delete',
          baseVersion: 1,
          patch: {},
        }),
      ),
    ).toMatchObject({ status: 'applied' });
    expect(await getMeal(itemId)).toMatchObject({ version: 2 });
    expect((await getMeal(itemId))?.deletedAt).toBeInstanceOf(Date);
  });

  it('removing a day keeps the meal item (as an idea) and its detail alive', async () => {
    const { tripId, dayId, itemId } = await setupTripWithMealItem(alice);
    await pushOne(alice, createMealDetails(tripId, itemId));
    await pushOne(
      alice,
      makeMutation({
        entity: 'trip_days',
        entityId: dayId,
        op: 'delete',
        baseVersion: 1,
        patch: {},
      }),
    );
    const [item] = await getDb().select().from(itineraryItems).where(eq(itineraryItems.id, itemId));
    expect(item).toMatchObject({ dayId: null, deletedAt: null });
    expect(await getMeal(itemId)).toMatchObject({ deletedAt: null, version: 1 });
  });

  it('changing the item kind away from meal does not touch the detail on the server', async () => {
    // Same as transport: the device queues its own detail delete; the server never infers it.
    const { tripId, itemId } = await setupTripWithMealItem(alice);
    await pushOne(alice, createMealDetails(tripId, itemId));
    expect(
      await pushOne(
        alice,
        makeMutation({
          entity: 'itinerary_items',
          entityId: itemId,
          op: 'update',
          baseVersion: 1,
          patch: { kind: 'activity' },
        }),
      ),
    ).toMatchObject({ status: 'applied' });
    expect(await getMeal(itemId)).toMatchObject({ deletedAt: null, version: 1 });
  });
});

describe('meal_details in pull', () => {
  it('lists the detail after its item and pages with the cursor', async () => {
    const { tripId, itemId } = await setupTripWithMealItem(alice);
    await pushOne(alice, createMealDetails(tripId, itemId, { meal_type: 'coffee' }));

    // seqs: trip 1, destination 2, day 3, item 4, detail 5. limit 4 ends exactly on the item.
    const first = (await pull(app, alice.token, '?limit=4')).json();
    expect(first.hasMore).toBe(true);
    expect(first.changes.at(-1)).toMatchObject({ entity: 'itinerary_items' });
    const second = (await pull(app, alice.token, `?cursor=${first.nextCursor}&limit=4`)).json();
    expect(second.hasMore).toBe(false);
    expect(second.changes).toHaveLength(1);
    expect(second.changes[0]).toMatchObject({
      entity: 'meal_details',
      serverSeq: 5,
      row: { id: itemId, meal_type: 'coffee' },
    });
  });
});
