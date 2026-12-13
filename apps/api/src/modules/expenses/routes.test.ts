import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import { getDb } from '../../db/client.js';
import { expenseBudgets, expenses, userSyncState } from '../../db/schema.js';
import { uuidv7 } from '../../lib/uuid.js';
import {
  cleanDb,
  createDay,
  createDestination,
  createExpense,
  createExpenseBudget,
  createItem,
  createStay,
  createTrip,
  makeMutation,
  pull,
  push,
  registerUser,
  type App,
  type TestUser,
} from '../../test/helpers.js';

// Expenses and budgets sync through POST /v1/sync/push and GET /v1/sync/pull as the entities
// `expenses` and `expense_budgets` (ADR 0023); there are no REST routes, so these are the
// endpoint tests.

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

async function getExpense(id: string) {
  const [row] = await getDb().select().from(expenses).where(eq(expenses.id, id));
  return row;
}

async function getBudget(id: string) {
  const [row] = await getDb().select().from(expenseBudgets).where(eq(expenseBudgets.id, id));
  return row;
}

interface Setup {
  tripId: string;
  dayId: string;
  itemId: string;
  stayId: string;
}

// Trip (seq 1), destination (2), day (3), item (4), stay (5).
async function setupTrip(user: TestUser): Promise<Setup> {
  const tripId = uuidv7();
  const dayId = uuidv7();
  const itemId = uuidv7();
  const stayId = uuidv7();
  const res = await push(app, user.token, [
    createTrip(tripId, { start_date: '2026-05-10', end_date: '2026-05-12' }),
    createDestination(tripId),
    createDay(tripId, '2026-05-10', dayId),
    createItem(tripId, dayId, itemId, { kind: 'meal', title: 'Dinner' }),
    createStay(tripId, stayId),
  ]);
  expect(res.json().results.map((r: { status: string }) => r.status)).toEqual(
    Array<string>(5).fill('applied'),
  );
  return { tripId, dayId, itemId, stayId };
}

type Entity = 'expenses' | 'expense_budgets';
const op = (
  entity: Entity | 'trips' | 'itinerary_items' | 'stays' | 'trip_days',
  entityId: string,
  kind: 'update' | 'delete',
  baseVersion: number,
  patch: Record<string, unknown> = {},
) => makeMutation({ entity, entityId, op: kind, baseVersion, patch });

const INVALID = { status: 'rejected', code: 'SYNC_MUTATION_INVALID' };
const NOT_FOUND = { status: 'rejected', code: 'SYNC_ENTITY_NOT_FOUND' };

describe('expenses push: create', () => {
  it('creates an unlinked expense with defaults, version 1 and the next server_seq', async () => {
    const { tripId } = await setupTrip(alice);
    const id = uuidv7();
    const result = await pushOne(alice, createExpense(tripId, id));
    expect(result).toEqual({ status: 'applied', version: 1, serverSeq: 6 });
    expect(await getExpense(id)).toMatchObject({
      userId: alice.userId,
      tripId,
      itemId: null,
      stayId: null,
      category: 'food',
      amountMinor: 1250,
      currency: 'EUR',
      spentOn: null,
      title: null,
      note: null,
      deletedAt: null,
      version: 1,
    });
  });

  it('creates item-linked and stay-linked expenses with all optional fields', async () => {
    const { tripId, itemId, stayId } = await setupTrip(alice);
    const a = uuidv7();
    const b = uuidv7();
    expect(
      await pushOne(
        alice,
        createExpense(tripId, a, {
          item_id: itemId,
          spent_on: '2026-05-10',
          title: 'Dinner at Gundel',
          note: 'Paid by card',
        }),
      ),
    ).toMatchObject({ status: 'applied' });
    expect(
      await pushOne(
        alice,
        createExpense(tripId, b, { stay_id: stayId, category: 'accommodation', currency: 'HUF' }),
      ),
    ).toMatchObject({ status: 'applied' });
    expect(await getExpense(a)).toMatchObject({
      itemId,
      stayId: null,
      spentOn: '2026-05-10',
      title: 'Dinner at Gundel',
      note: 'Paid by card',
    });
    expect(await getExpense(b)).toMatchObject({ itemId: null, stayId, currency: 'HUF' });
  });

  it('accepts the amount bounds 1 and 10^13 and every category', async () => {
    const { tripId } = await setupTrip(alice);
    for (const patch of [
      { amount_minor: 1 },
      { amount_minor: 10 ** 13 },
      ...['accommodation', 'transport', 'food', 'activities', 'shopping', 'fees', 'other'].map(
        (category) => ({ category }),
      ),
    ]) {
      expect(await pushOne(alice, createExpense(tripId, uuidv7(), patch))).toMatchObject({
        status: 'applied',
      });
    }
  });

  it('accepts an expense created in the same batch as its trip and item', async () => {
    const tripId = uuidv7();
    const itemId = uuidv7();
    const id = uuidv7();
    const res = await push(app, alice.token, [
      createTrip(tripId),
      createItem(tripId, null, itemId),
      createExpense(tripId, id, { item_id: itemId }),
    ]);
    expect(res.json().results.map((r: { status: string }) => r.status)).toEqual([
      'applied',
      'applied',
      'applied',
    ]);
    expect(await getExpense(id)).toMatchObject({ itemId });
  });

  it('puts bigint amounts on the wire as numbers, without user_id', async () => {
    const { tripId, itemId } = await setupTrip(alice);
    const id = uuidv7();
    await pushOne(
      alice,
      createExpense(tripId, id, {
        item_id: itemId,
        amount_minor: 10 ** 13,
        currency: 'JPY',
        spent_on: '2026-05-11',
        title: 'Sushi',
      }),
    );
    const { changes } = (await pull(app, alice.token, '?cursor=5')).json();
    expect(changes).toHaveLength(1);
    expect(changes[0].entity).toBe('expenses');
    expect(typeof changes[0].row.amount_minor).toBe('number');
    expect(changes[0].row).toEqual({
      id,
      trip_id: tripId,
      item_id: itemId,
      stay_id: null,
      category: 'food',
      amount_minor: 10 ** 13,
      currency: 'JPY',
      spent_on: '2026-05-11',
      title: 'Sushi',
      note: null,
      version: 1,
      server_seq: 6,
      created_at: expect.any(String),
      updated_at: expect.any(String),
      deleted_at: null,
    });
  });
});

describe('expenses push: validation (every CHECK is a rejection, not a 500)', () => {
  const cases: Array<[string, (s: Setup) => Record<string, unknown>]> = [
    ['both links', (s) => ({ item_id: s.itemId, stay_id: s.stayId })],
    ['a zero amount', () => ({ amount_minor: 0 })],
    ['a negative amount', () => ({ amount_minor: -5 })],
    ['an amount over the cap', () => ({ amount_minor: 10 ** 13 + 1 })],
    ['a fractional amount', () => ({ amount_minor: 12.5 })],
    ['a string amount', () => ({ amount_minor: '1250' })],
    ['a lowercase currency', () => ({ currency: 'eur' })],
    ['a 4-letter currency', () => ({ currency: 'EURO' })],
    ['a missing currency', () => ({ currency: undefined })],
    ['an unknown category', () => ({ category: 'gifts' })],
    ['an empty title', () => ({ title: '' })],
    ['a 201-char title', () => ({ title: 'x'.repeat(201) })],
    ['an empty note', () => ({ note: '' })],
    ['a 2001-char note', () => ({ note: 'x'.repeat(2001) })],
    ['a malformed date', () => ({ spent_on: '2026-5-1' })],
    ['an impossible date', () => ({ spent_on: '2026-02-30' })],
    ['a malformed link id', () => ({ item_id: 'not-a-uuid' })],
    ['an unknown field', () => ({ day_id: uuidv7() })],
  ];

  it.each(cases)('rejects %s', async (_name, build) => {
    const setup = await setupTrip(alice);
    const id = uuidv7();
    expect(await pushOne(alice, createExpense(setup.tripId, id, build(setup)))).toMatchObject(
      INVALID,
    );
    expect(await getExpense(id)).toBeUndefined();
  });

  it('accepts a 200-char title and a 2000-char note', async () => {
    const { tripId } = await setupTrip(alice);
    expect(
      await pushOne(
        alice,
        createExpense(tripId, uuidv7(), { title: 'x'.repeat(200), note: 'y'.repeat(2000) }),
      ),
    ).toMatchObject({ status: 'applied' });
  });

  it('keeps the database CHECKs as a backstop', async () => {
    const { tripId, itemId, stayId } = await setupTrip(alice);
    const base = {
      userId: alice.userId,
      tripId,
      serverSeq: 99,
      category: 'food',
      amountMinor: 100,
      currency: 'EUR',
    };
    const insert = (values: Partial<typeof expenses.$inferInsert>) =>
      getDb()
        .insert(expenses)
        .values({ ...base, id: uuidv7(), ...values });
    await expect(insert({ itemId, stayId })).rejects.toThrow();
    await expect(insert({ amountMinor: 0 })).rejects.toThrow();
    await expect(insert({ amountMinor: 10 ** 13 + 1 })).rejects.toThrow();
    await expect(insert({ currency: 'eur' })).rejects.toThrow();
    await expect(insert({ category: 'gifts' })).rejects.toThrow();
    await expect(insert({ title: '' })).rejects.toThrow();
    await expect(insert({ note: '' })).rejects.toThrow();
    const insertBudget = (values: Partial<typeof expenseBudgets.$inferInsert>) =>
      getDb()
        .insert(expenseBudgets)
        .values({
          userId: alice.userId,
          tripId,
          serverSeq: 99,
          category: 'food',
          currency: 'EUR',
          amountMinor: 100,
          id: uuidv7(),
          ...values,
        });
    await expect(insertBudget({ amountMinor: 0 })).rejects.toThrow();
    await expect(insertBudget({ amountMinor: 10 ** 13 + 1 })).rejects.toThrow();
    await expect(insertBudget({ currency: 'EU' })).rejects.toThrow();
    await expect(insertBudget({ category: 'gifts' })).rejects.toThrow();
  });

  it('returns 401 without a token', async () => {
    const { tripId } = await setupTrip(alice);
    expect((await push(app, undefined, [createExpense(tripId)])).statusCode).toBe(401);
  });

  it('rejects an expense on a deleted trip', async () => {
    const { tripId } = await setupTrip(alice);
    await pushOne(alice, op('trips', tripId, 'delete', 1));
    expect(await pushOne(alice, createExpense(tripId))).toMatchObject(NOT_FOUND);
  });

  it('rejects an update with a bad shape without changing the row', async () => {
    const { tripId, itemId, stayId } = await setupTrip(alice);
    const id = uuidv7();
    await pushOne(alice, createExpense(tripId, id));
    const patches: Array<Record<string, unknown>> = [
      {},
      { amount_minor: 500 }, // pair: needs currency
      { currency: 'USD' }, // pair: needs amount_minor
      { amount_minor: 0, currency: 'USD' },
      { amount_minor: 10 ** 13 + 1, currency: 'USD' },
      { item_id: itemId }, // pair: needs stay_id
      { stay_id: stayId },
      { item_id: itemId, stay_id: stayId }, // both set
      { category: 'gifts' },
      { title: '' },
      { note: 'x'.repeat(2001) },
      { trip_id: uuidv7() },
      { spent_on: 'tomorrow' },
    ];
    for (const patch of patches) {
      expect(await pushOne(alice, op('expenses', id, 'update', 1, patch))).toMatchObject(INVALID);
    }
    expect(await getExpense(id)).toMatchObject({ amountMinor: 1250, currency: 'EUR', version: 1 });
  });
});

describe('expenses push: update, replay, conflict, delete', () => {
  it('updates fields independently, clears nullable ones and bumps the version', async () => {
    const { tripId } = await setupTrip(alice);
    const id = uuidv7();
    await pushOne(alice, createExpense(tripId, id, { title: 'Lunch', note: 'n' }));
    expect(
      await pushOne(
        alice,
        op('expenses', id, 'update', 1, { amount_minor: 99000, currency: 'JPY' }),
      ),
    ).toMatchObject({ status: 'applied', version: 2 });
    expect(
      await pushOne(
        alice,
        op('expenses', id, 'update', 2, {
          category: 'shopping',
          spent_on: '2026-05-11',
          title: null,
          note: null,
        }),
      ),
    ).toMatchObject({ status: 'applied', version: 3 });
    expect(await getExpense(id)).toMatchObject({
      amountMinor: 99000,
      currency: 'JPY',
      category: 'shopping',
      spentOn: '2026-05-11',
      title: null,
      note: null,
      version: 3,
    });
  });

  it('replaying the same mutation id returns the stored result without a second apply', async () => {
    const { tripId } = await setupTrip(alice);
    const mutation = createExpense(tripId);
    const first = await pushOne(alice, mutation);
    const seqAfterFirst = await lastSeq(alice.userId);
    expect(await pushOne(alice, mutation)).toEqual(first);
    expect(await lastSeq(alice.userId)).toBe(seqAfterFirst);
  });

  it('treats a create for an existing id (lost ledger entry) as an applied replay', async () => {
    const { tripId } = await setupTrip(alice);
    const id = uuidv7();
    await pushOne(alice, createExpense(tripId, id, { amount_minor: 100 }));
    expect(await pushOne(alice, createExpense(tripId, id, { amount_minor: 900 }))).toMatchObject({
      status: 'applied',
      version: 1,
    });
    expect((await getExpense(id))?.amountMinor).toBe(100);
  });

  it('returns a conflict with the current row for a stale base version', async () => {
    const { tripId } = await setupTrip(alice);
    const id = uuidv7();
    await pushOne(alice, createExpense(tripId, id));
    await pushOne(alice, op('expenses', id, 'update', 1, { title: 'Server title' }));
    const result = await pushOne(alice, op('expenses', id, 'update', 1, { note: 'Mine' }));
    expect(result).toMatchObject({
      status: 'conflict',
      current: { id, title: 'Server title', note: null, amount_minor: 1250, version: 2 },
    });
    expect(await getExpense(id)).toMatchObject({ title: 'Server title', note: null, version: 2 });
    expect(await pushOne(alice, op('expenses', id, 'update', 2, { note: 'Mine' }))).toMatchObject({
      status: 'applied',
      version: 3,
    });
  });

  it('soft-deletes, treats a repeated delete as applied and conflicts on editing the tombstone', async () => {
    const { tripId } = await setupTrip(alice);
    const id = uuidv7();
    await pushOne(alice, createExpense(tripId, id));
    expect(await pushOne(alice, op('expenses', id, 'delete', 1))).toMatchObject({
      status: 'applied',
      version: 2,
    });
    expect((await getExpense(id))?.deletedAt).toBeInstanceOf(Date);
    expect(await pushOne(alice, op('expenses', id, 'delete', 1))).toMatchObject({
      status: 'applied',
      version: 2,
    });
    expect(await pushOne(alice, op('expenses', id, 'update', 2, { title: 'x' }))).toMatchObject({
      status: 'conflict',
      current: { id, deleted_at: expect.any(String) },
    });
  });
});

describe('expense links: create and update', () => {
  it('changes the link with item_id + stay_id together and can drop it', async () => {
    const { tripId, itemId, stayId } = await setupTrip(alice);
    const id = uuidv7();
    await pushOne(alice, createExpense(tripId, id, { item_id: itemId }));
    expect(
      await pushOne(alice, op('expenses', id, 'update', 1, { item_id: null, stay_id: stayId })),
    ).toMatchObject({ status: 'applied', version: 2 });
    expect(await getExpense(id)).toMatchObject({ itemId: null, stayId });
    expect(
      await pushOne(alice, op('expenses', id, 'update', 2, { item_id: itemId, stay_id: null })),
    ).toMatchObject({ status: 'applied', version: 3 });
    expect(await getExpense(id)).toMatchObject({ itemId, stayId: null });
    expect(
      await pushOne(alice, op('expenses', id, 'update', 3, { item_id: null, stay_id: null })),
    ).toMatchObject({ status: 'applied', version: 4 });
    expect(await getExpense(id)).toMatchObject({ itemId: null, stayId: null });
  });

  it('stores a create linked to an already-deleted item or stay live with the link dropped', async () => {
    const { tripId, itemId, stayId } = await setupTrip(alice);
    await pushOne(alice, op('itinerary_items', itemId, 'delete', 1));
    await pushOne(alice, op('stays', stayId, 'delete', 1));
    const onItem = uuidv7();
    const onStay = uuidv7();
    expect(await pushOne(alice, createExpense(tripId, onItem, { item_id: itemId }))).toMatchObject({
      status: 'applied',
      version: 1,
    });
    expect(await pushOne(alice, createExpense(tripId, onStay, { stay_id: stayId }))).toMatchObject({
      status: 'applied',
    });
    for (const id of [onItem, onStay]) {
      expect(await getExpense(id)).toMatchObject({
        itemId: null,
        stayId: null,
        deletedAt: null,
        amountMinor: 1250,
      });
    }
  });

  it('applies an update to a deleted target live with the link dropped, other fields kept', async () => {
    const { tripId, itemId, stayId } = await setupTrip(alice);
    const id = uuidv7();
    await pushOne(alice, createExpense(tripId, id, { stay_id: stayId }));
    await pushOne(alice, op('itinerary_items', itemId, 'delete', 1));
    expect(
      await pushOne(
        alice,
        op('expenses', id, 'update', 1, { item_id: itemId, stay_id: null, title: 'Kept' }),
      ),
    ).toMatchObject({ status: 'applied', version: 2 });
    expect(await getExpense(id)).toMatchObject({
      itemId: null,
      stayId: null,
      title: 'Kept',
      deletedAt: null,
    });
  });

  it('rejects a link to another user’s item or stay (create and update) as not found', async () => {
    const { tripId, itemId, stayId } = await setupTrip(alice);
    const bobTrip = uuidv7();
    await pushOne(bob, createTrip(bobTrip));
    const bobExpense = uuidv7();
    await pushOne(bob, createExpense(bobTrip, bobExpense));
    for (const target of [{ item_id: itemId }, { stay_id: stayId }]) {
      // My trip with my target, and his own trip with my target id: both are "not found".
      for (const trip of [tripId, bobTrip]) {
        const id = uuidv7();
        expect(await pushOne(bob, createExpense(trip, id, target))).toMatchObject(NOT_FOUND);
        expect(await getExpense(id)).toBeUndefined();
      }
      const link = { item_id: target.item_id ?? null, stay_id: target.stay_id ?? null };
      expect(await pushOne(bob, op('expenses', bobExpense, 'update', 1, link))).toMatchObject(
        NOT_FOUND,
      );
    }
    expect(await getExpense(bobExpense)).toMatchObject({ itemId: null, stayId: null, version: 1 });
  });

  it('rejects a link to a target of another of my trips (create and update)', async () => {
    const { itemId, stayId } = await setupTrip(alice);
    const otherTrip = uuidv7();
    const own = uuidv7();
    await pushOne(alice, createTrip(otherTrip));
    await pushOne(alice, createExpense(otherTrip, own));
    for (const target of [{ item_id: itemId }, { stay_id: stayId }]) {
      const id = uuidv7();
      expect(await pushOne(alice, createExpense(otherTrip, id, target))).toMatchObject(NOT_FOUND);
      expect(await getExpense(id)).toBeUndefined();
      const link = { item_id: target.item_id ?? null, stay_id: target.stay_id ?? null };
      expect(await pushOne(alice, op('expenses', own, 'update', 1, link))).toMatchObject(NOT_FOUND);
    }
    expect(await getExpense(own)).toMatchObject({ itemId: null, stayId: null, version: 1 });
  });

  it('rejects a link id that does not exist at all', async () => {
    const { tripId } = await setupTrip(alice);
    for (const target of [{ item_id: uuidv7() }, { stay_id: uuidv7() }]) {
      expect(await pushOne(alice, createExpense(tripId, uuidv7(), target))).toMatchObject(
        NOT_FOUND,
      );
    }
  });
});

describe('expenses ownership', () => {
  it('rejects creating an expense on another user’s trip', async () => {
    const { tripId } = await setupTrip(alice);
    const id = uuidv7();
    expect(await pushOne(bob, createExpense(tripId, id))).toMatchObject(NOT_FOUND);
    expect(await getExpense(id)).toBeUndefined();
  });

  it('never updates, deletes or reveals another user’s expense', async () => {
    const { tripId } = await setupTrip(alice);
    const id = uuidv7();
    await pushOne(alice, createExpense(tripId, id));
    const unknown = uuidv7();
    for (const kind of ['update', 'delete'] as const) {
      const mk = (target: string) =>
        op('expenses', target, kind, 1, kind === 'update' ? { title: 'hijack' } : {});
      const foreign = await pushOne(bob, mk(id));
      expect(foreign).toMatchObject(NOT_FOUND);
      expect(foreign).toEqual(await pushOne(bob, mk(unknown)));
    }
    expect(await getExpense(id)).toMatchObject({ title: null, version: 1, deletedAt: null });
    expect((await pull(app, bob.token)).json()).toEqual({
      changes: [],
      nextCursor: 0,
      hasMore: false,
    });
  });

  it('never creates, updates or deletes another user’s budget', async () => {
    const { tripId } = await setupTrip(alice);
    const id = uuidv7();
    await pushOne(alice, createExpenseBudget(tripId, id));
    const foreignCreate = uuidv7();
    expect(await pushOne(bob, createExpenseBudget(tripId, foreignCreate))).toMatchObject(NOT_FOUND);
    expect(await getBudget(foreignCreate)).toBeUndefined();
    const unknown = uuidv7();
    for (const kind of ['update', 'delete'] as const) {
      const mk = (target: string) =>
        op('expense_budgets', target, kind, 1, kind === 'update' ? { amount_minor: 1 } : {});
      const foreign = await pushOne(bob, mk(id));
      expect(foreign).toMatchObject(NOT_FOUND);
      expect(foreign).toEqual(await pushOne(bob, mk(unknown)));
    }
    expect(await getBudget(id)).toMatchObject({ amountMinor: 30000, version: 1, deletedAt: null });
  });
});

describe('expense cascades', () => {
  it('deleting an item tombstones its linked expenses with their own version and a later server_seq', async () => {
    const { tripId, itemId, stayId } = await setupTrip(alice);
    const onItem = uuidv7();
    const onStay = uuidv7();
    const loose = uuidv7();
    await pushOne(alice, createExpense(tripId, onItem, { item_id: itemId }));
    await pushOne(alice, createExpense(tripId, onStay, { stay_id: stayId }));
    await pushOne(alice, createExpense(tripId, loose));
    const result = await pushOne(alice, op('itinerary_items', itemId, 'delete', 1));
    expect(result).toMatchObject({ status: 'applied', serverSeq: 9 });
    expect(await getExpense(onItem)).toMatchObject({ version: 2, serverSeq: 10 });
    expect((await getExpense(onItem))?.deletedAt).toBeInstanceOf(Date);
    expect(await getExpense(onStay)).toMatchObject({ version: 1, deletedAt: null });
    expect(await getExpense(loose)).toMatchObject({ version: 1, deletedAt: null });

    const { changes } = (await pull(app, alice.token, '?cursor=8')).json();
    expect(changes.map((c: { entity: string }) => c.entity)).toEqual([
      'itinerary_items',
      'expenses',
    ]);
    expect(changes[1].row.deleted_at).toEqual(expect.any(String));
  });

  it('deleting a stay tombstones its linked expenses only', async () => {
    const { tripId, itemId, stayId } = await setupTrip(alice);
    const a = uuidv7();
    const b = uuidv7();
    const onItem = uuidv7();
    await pushOne(alice, createExpense(tripId, a, { stay_id: stayId, currency: 'EUR' }));
    await pushOne(alice, createExpense(tripId, b, { stay_id: stayId, currency: 'TRY' }));
    await pushOne(alice, createExpense(tripId, onItem, { item_id: itemId }));
    await pushOne(alice, op('stays', stayId, 'delete', 1));
    for (const id of [a, b]) {
      expect(await getExpense(id)).toMatchObject({ version: 2 });
      expect((await getExpense(id))?.deletedAt).toBeInstanceOf(Date);
    }
    expect(await getExpense(onItem)).toMatchObject({ version: 1, deletedAt: null });
  });

  it('deleting the trip tombstones expenses and budgets, linked or not', async () => {
    const { tripId, itemId, stayId } = await setupTrip(alice);
    const expenseIds = [uuidv7(), uuidv7(), uuidv7()];
    const budgetIds = [uuidv7(), uuidv7()];
    await pushOne(alice, createExpense(tripId, expenseIds[0], { item_id: itemId }));
    await pushOne(alice, createExpense(tripId, expenseIds[1], { stay_id: stayId }));
    await pushOne(alice, createExpense(tripId, expenseIds[2]));
    await pushOne(alice, createExpenseBudget(tripId, budgetIds[0]));
    await pushOne(alice, createExpenseBudget(tripId, budgetIds[1], { currency: 'TRY' }));
    const before = await lastSeq(alice.userId);
    expect(await pushOne(alice, op('trips', tripId, 'delete', 1))).toMatchObject({
      status: 'applied',
    });
    for (const id of expenseIds) {
      const row = await getExpense(id);
      expect(row?.deletedAt).toBeInstanceOf(Date);
      expect(row?.serverSeq).toBeGreaterThan(before);
    }
    for (const id of budgetIds) {
      const row = await getBudget(id);
      expect(row?.deletedAt).toBeInstanceOf(Date);
      expect(row).toMatchObject({ version: 2 });
      expect(row?.serverSeq).toBeGreaterThan(before);
    }
    const { changes } = (await pull(app, alice.token, `?cursor=${before}`)).json();
    const tombstones = changes.filter(
      (c: { entity: string; row: { deleted_at: string | null } }) =>
        (c.entity === 'expenses' || c.entity === 'expense_budgets') && c.row.deleted_at !== null,
    );
    expect(tombstones).toHaveLength(5);
  });

  it('removing a day leaves expenses and budgets untouched', async () => {
    const { tripId, dayId, itemId } = await setupTrip(alice);
    const id = uuidv7();
    const budget = uuidv7();
    await pushOne(alice, createExpense(tripId, id, { item_id: itemId }));
    await pushOne(alice, createExpenseBudget(tripId, budget));
    expect(await pushOne(alice, op('trip_days', dayId, 'delete', 1))).toMatchObject({
      status: 'applied',
    });
    expect(await getExpense(id)).toMatchObject({ itemId, version: 1, deletedAt: null });
    expect(await getBudget(budget)).toMatchObject({ version: 1, deletedAt: null });
  });
});

describe('expense budgets', () => {
  it('creates a budget and returns it on pull as numbers without user_id', async () => {
    const { tripId } = await setupTrip(alice);
    const id = uuidv7();
    expect(
      await pushOne(alice, createExpenseBudget(tripId, id, { category: 'accommodation' })),
    ).toEqual({ status: 'applied', version: 1, serverSeq: 6 });
    const { changes } = (await pull(app, alice.token, '?cursor=5')).json();
    expect(changes[0].entity).toBe('expense_budgets');
    expect(typeof changes[0].row.amount_minor).toBe('number');
    expect(changes[0].row).toEqual({
      id,
      trip_id: tripId,
      category: 'accommodation',
      currency: 'EUR',
      amount_minor: 30000,
      version: 1,
      server_seq: 6,
      created_at: expect.any(String),
      updated_at: expect.any(String),
      deleted_at: null,
    });
  });

  it('accepts a duplicate (trip, category, currency): there is no uniqueness rule', async () => {
    const { tripId } = await setupTrip(alice);
    const a = uuidv7();
    const b = uuidv7();
    expect(await pushOne(alice, createExpenseBudget(tripId, a))).toMatchObject({
      status: 'applied',
    });
    expect(
      await pushOne(alice, createExpenseBudget(tripId, b, { amount_minor: 45000 })),
    ).toMatchObject({ status: 'applied', version: 1 });
    expect(await getBudget(a)).toMatchObject({ amountMinor: 30000, deletedAt: null });
    expect(await getBudget(b)).toMatchObject({ amountMinor: 45000, deletedAt: null });
  });

  it('updates the amount, conflicts on a stale version and soft-deletes', async () => {
    const { tripId } = await setupTrip(alice);
    const id = uuidv7();
    await pushOne(alice, createExpenseBudget(tripId, id));
    expect(
      await pushOne(alice, op('expense_budgets', id, 'update', 1, { amount_minor: 50000 })),
    ).toMatchObject({ status: 'applied', version: 2 });
    expect(
      await pushOne(alice, op('expense_budgets', id, 'update', 1, { amount_minor: 1 })),
    ).toMatchObject({ status: 'conflict', current: { id, amount_minor: 50000, version: 2 } });
    expect(await pushOne(alice, op('expense_budgets', id, 'delete', 2))).toMatchObject({
      status: 'applied',
      version: 3,
    });
    expect((await getBudget(id))?.deletedAt).toBeInstanceOf(Date);
  });

  it('replays the same mutation id without a second apply', async () => {
    const { tripId } = await setupTrip(alice);
    const mutation = createExpenseBudget(tripId);
    const first = await pushOne(alice, mutation);
    const seqAfterFirst = await lastSeq(alice.userId);
    expect(await pushOne(alice, mutation)).toEqual(first);
    expect(await lastSeq(alice.userId)).toBe(seqAfterFirst);
  });

  it('rejects category or currency in an update and other bad shapes', async () => {
    const { tripId } = await setupTrip(alice);
    const id = uuidv7();
    await pushOne(alice, createExpenseBudget(tripId, id));
    const patches: Array<Record<string, unknown>> = [
      { category: 'fees' },
      { currency: 'USD' },
      { trip_id: uuidv7() },
      { amount_minor: 0 },
      { amount_minor: 10 ** 13 + 1 },
      { amount_minor: 1.5 },
      {},
    ];
    for (const patch of patches) {
      expect(await pushOne(alice, op('expense_budgets', id, 'update', 1, patch))).toMatchObject(
        INVALID,
      );
    }
    expect(await getBudget(id)).toMatchObject({ category: 'food', currency: 'EUR', version: 1 });
  });

  it('rejects invalid creates and a budget on a deleted trip', async () => {
    const { tripId } = await setupTrip(alice);
    const cases: Array<Record<string, unknown>> = [
      { amount_minor: 0 },
      { amount_minor: -1 },
      { amount_minor: 10 ** 13 + 1 },
      { currency: 'eur' },
      { currency: undefined },
      { category: 'gifts' },
      { category: undefined },
      { title: 'not a budget field' },
    ];
    for (const patch of cases) {
      const id = uuidv7();
      expect(await pushOne(alice, createExpenseBudget(tripId, id, patch))).toMatchObject(INVALID);
      expect(await getBudget(id)).toBeUndefined();
    }
    expect((await push(app, undefined, [createExpenseBudget(tripId)])).statusCode).toBe(401);
    await pushOne(alice, op('trips', tripId, 'delete', 1));
    expect(await pushOne(alice, createExpenseBudget(tripId))).toMatchObject(NOT_FOUND);
  });
});

describe('expenses in pull', () => {
  it('lists expenses and budgets after their parents in server_seq order and pages with the cursor', async () => {
    const { tripId, itemId } = await setupTrip(alice);
    const id = uuidv7();
    const budget = uuidv7();
    await pushOne(alice, createExpense(tripId, id, { item_id: itemId }));
    await pushOne(alice, createExpenseBudget(tripId, budget));
    const { changes } = (await pull(app, alice.token)).json();
    expect(changes.map((c: { entity: string }) => c.entity)).toEqual([
      'trips',
      'destinations',
      'trip_days',
      'itinerary_items',
      'stays',
      'expenses',
      'expense_budgets',
    ]);
    const first = (await pull(app, alice.token, '?limit=6')).json();
    expect(first.hasMore).toBe(true);
    const second = (await pull(app, alice.token, `?cursor=${first.nextCursor}&limit=6`)).json();
    expect(second.hasMore).toBe(false);
    expect(second.changes[0]).toMatchObject({ entity: 'expense_budgets', serverSeq: 7 });
  });

  it('returns nothing of another user’s expenses or budgets', async () => {
    const { tripId } = await setupTrip(alice);
    await pushOne(alice, createExpense(tripId));
    await pushOne(alice, createExpenseBudget(tripId));
    expect((await pull(app, bob.token)).json().changes).toEqual([]);
  });
});
