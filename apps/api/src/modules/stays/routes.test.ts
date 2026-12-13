import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import { getDb } from '../../db/client.js';
import { stays, userSyncState } from '../../db/schema.js';
import { uuidv7 } from '../../lib/uuid.js';
import {
  cleanDb,
  createStay,
  createTrip,
  makeMutation,
  pull,
  push,
  registerUser,
  type App,
  type TestUser,
} from '../../test/helpers.js';

// Stays sync through POST /v1/sync/push and GET /v1/sync/pull as the entity `stays` (ADR 0018).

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

async function getStay(id: string) {
  const [row] = await getDb().select().from(stays).where(eq(stays.id, id));
  return row;
}

async function newTrip(user: TestUser): Promise<string> {
  const tripId = uuidv7();
  await pushOne(user, createTrip(tripId, { start_date: '2026-05-10', end_date: '2026-05-20' }));
  return tripId;
}

const rejected = { status: 'rejected', code: 'SYNC_MUTATION_INVALID' };

describe('stays push: create', () => {
  it('creates a minimal stay with defaults, version 1 and the next server_seq', async () => {
    const tripId = await newTrip(alice);
    const mutation = createStay(tripId);
    expect(await pushOne(alice, mutation)).toEqual({ status: 'applied', version: 1, serverSeq: 2 });
    expect(await getStay(mutation.entityId)).toMatchObject({
      userId: alice.userId,
      tripId,
      name: 'Hotel Astoria',
      timezone: 'Europe/Budapest',
      checkInDate: '2026-05-12',
      checkInTime: null,
      checkOutDate: '2026-05-16',
      checkOutTime: null,
      costMinor: null,
      deletedAt: null,
      version: 1,
    });
  });

  it('stores every field and returns the wire row on pull without user_id', async () => {
    const tripId = await newTrip(alice);
    const mutation = createStay(tripId, uuidv7(), {
      address: 'Kossuth Lajos u. 19, Budapest',
      check_in_time: '15:00',
      check_out_time: '11:00',
      booking_ref: 'ABC123',
      booking_url: 'https://example.com/booking',
      cost_minor: 48000,
      cost_currency: 'EUR',
    });
    expect(await pushOne(alice, mutation)).toMatchObject({ status: 'applied' });
    const { changes } = (await pull(app, alice.token)).json();
    const change = changes.find((c: { entity: string }) => c.entity === 'stays');
    expect(change.row).toEqual({
      id: mutation.entityId,
      trip_id: tripId,
      name: 'Hotel Astoria',
      address: 'Kossuth Lajos u. 19, Budapest',
      timezone: 'Europe/Budapest',
      check_in_date: '2026-05-12',
      check_in_time: '15:00',
      check_out_date: '2026-05-16',
      check_out_time: '11:00',
      booking_ref: 'ABC123',
      booking_url: 'https://example.com/booking',
      cost_minor: 48000,
      cost_currency: 'EUR',
      version: 1,
      server_seq: 2,
      created_at: expect.any(String),
      updated_at: expect.any(String),
      deleted_at: null,
    });
  });

  it('stores an uppercase-scheme booking url with a lowercase scheme', async () => {
    const tripId = await newTrip(alice);
    const mutation = createStay(tripId, uuidv7(), { booking_url: 'Https://Example.com/Booking' });
    expect(await pushOne(alice, mutation)).toMatchObject({ status: 'applied' });
    expect((await getStay(mutation.entityId))?.bookingUrl).toBe('https://Example.com/Booking');
  });

  it('accepts a stay created in the same batch as its trip', async () => {
    const tripId = uuidv7();
    const res = await push(app, alice.token, [createTrip(tripId), createStay(tripId)]);
    expect(res.json().results.map((r: { status: string }) => r.status)).toEqual([
      'applied',
      'applied',
    ]);
  });

  it('allows a stay outside the trip dates (a client rule, not a server rule)', async () => {
    const tripId = await newTrip(alice);
    const result = await pushOne(
      alice,
      createStay(tripId, uuidv7(), { check_in_date: '2026-06-01', check_out_date: '2026-06-03' }),
    );
    expect(result).toMatchObject({ status: 'applied' });
  });
});

describe('stays push: validation', () => {
  it.each([
    ['same-day check-out', { check_out_date: '2026-05-12' }],
    ['check-out before check-in', { check_out_date: '2026-05-10' }],
    ['an impossible date', { check_in_date: '2026-02-30' }],
    ['a bad check-in time', { check_in_time: '24:00' }],
    ['a time without leading zero', { check_out_time: '9:30' }],
    ['an unknown timezone', { timezone: 'Mars/Olympus' }],
    ['an offset instead of a zone', { timezone: '+02:00' }],
    ['cost without currency', { cost_minor: 100 }],
    ['currency without cost', { cost_currency: 'EUR' }],
    ['a negative cost', { cost_minor: -1, cost_currency: 'EUR' }],
    ['a lowercase currency', { cost_minor: 1, cost_currency: 'eur' }],
    ['a non-http booking url', { booking_url: 'ftp://example.com' }],
    ['an empty name', { name: '   ' }],
    ['an over-long address', { address: 'x'.repeat(501) }],
    ['an unknown field', { phone: '123' }],
    ['a smuggled user_id', { user_id: uuidv7() }],
  ])('rejects %s', async (_label, patch) => {
    const tripId = await newTrip(alice);
    const mutation = createStay(tripId, uuidv7(), patch);
    expect(await pushOne(alice, mutation)).toMatchObject(rejected);
    expect(await getStay(mutation.entityId)).toBeUndefined();
  });

  it('returns 401 without a token and 400 for a malformed entity id', async () => {
    const tripId = await newTrip(alice);
    expect((await push(app, undefined, [createStay(tripId)])).statusCode).toBe(401);
    const res = await push(app, alice.token, [{ ...createStay(tripId), entityId: 'nope' }]);
    expect(res.statusCode).toBe(400);
  });
});

describe('stays push: update, replay, conflict, delete', () => {
  async function created() {
    const tripId = await newTrip(alice);
    const mutation = createStay(tripId, uuidv7(), { check_in_time: '15:00' });
    await pushOne(alice, mutation);
    return { tripId, id: mutation.entityId };
  }
  const edit = (id: string, patch: Record<string, unknown>, baseVersion = 1) =>
    makeMutation({ entity: 'stays', entityId: id, op: 'update', baseVersion, patch });

  it('updates fields, bumps the version and keeps the rest', async () => {
    const { id } = await created();
    expect(
      await pushOne(alice, edit(id, { name: 'Hotel Gellert', check_in_time: null })),
    ).toMatchObject({ status: 'applied', version: 2 });
    expect(await getStay(id)).toMatchObject({
      name: 'Hotel Gellert',
      checkInTime: null,
      checkInDate: '2026-05-12',
      version: 2,
    });
  });

  it('judges a one-sided date change against the stored other date', async () => {
    const { id } = await created();
    expect(await pushOne(alice, edit(id, { check_out_date: '2026-05-12' }))).toMatchObject(
      rejected,
    );
    expect(await pushOne(alice, edit(id, { check_in_date: '2026-05-16' }))).toMatchObject(rejected);
    expect(await pushOne(alice, edit(id, { check_out_date: '2026-05-18' }))).toMatchObject({
      status: 'applied',
    });
  });

  it('rejects a one-sided cost change and a cost pair split across stored values', async () => {
    const { id } = await created();
    expect(await pushOne(alice, edit(id, { cost_minor: 5 }))).toMatchObject(rejected);
    expect(await pushOne(alice, edit(id, {}))).toMatchObject(rejected);
    expect(await pushOne(alice, edit(id, { trip_id: uuidv7() }))).toMatchObject(rejected);
  });

  it('replaying the same mutation id does not apply twice', async () => {
    const tripId = await newTrip(alice);
    const mutation = createStay(tripId);
    const first = await pushOne(alice, mutation);
    const seq = await lastSeq(alice.userId);
    expect(await pushOne(alice, mutation)).toEqual(first);
    expect(await lastSeq(alice.userId)).toBe(seq);
  });

  it('returns a conflict with the current row for a stale base version', async () => {
    const { id } = await created();
    await pushOne(alice, edit(id, { name: 'Server name' }));
    const result = await pushOne(alice, edit(id, { name: 'Stale name' }));
    expect(result).toMatchObject({
      status: 'conflict',
      current: { id, name: 'Server name', version: 2 },
    });
    expect(await getStay(id)).toMatchObject({ name: 'Server name' });
  });

  it('soft-deletes and conflicts on editing the tombstone', async () => {
    const { id } = await created();
    const del = makeMutation({
      entity: 'stays',
      entityId: id,
      op: 'delete',
      baseVersion: 1,
      patch: {},
    });
    expect(await pushOne(alice, del)).toMatchObject({ status: 'applied', version: 2 });
    expect((await getStay(id))?.deletedAt).toBeInstanceOf(Date);
    expect(await pushOne(alice, edit(id, { name: 'x' }, 2))).toMatchObject({
      status: 'conflict',
      current: { deleted_at: expect.any(String) },
    });
  });
});

describe('stays ownership', () => {
  it('rejects a stay for another user’s trip and for a deleted trip', async () => {
    const aliceTrip = await newTrip(alice);
    expect(await pushOne(bob, createStay(aliceTrip))).toMatchObject({
      status: 'rejected',
      code: 'SYNC_ENTITY_NOT_FOUND',
    });
    await pushOne(
      alice,
      makeMutation({
        entity: 'trips',
        entityId: aliceTrip,
        op: 'delete',
        baseVersion: 1,
        patch: {},
      }),
    );
    expect(await pushOne(alice, createStay(aliceTrip))).toMatchObject({
      status: 'rejected',
      code: 'SYNC_ENTITY_NOT_FOUND',
    });
  });

  it('never updates, deletes or reveals another user’s stay', async () => {
    const tripId = await newTrip(alice);
    const mutation = createStay(tripId);
    await pushOne(alice, mutation);
    const mk = (id: string, op: 'update' | 'delete') =>
      makeMutation({
        entity: 'stays',
        entityId: id,
        op,
        baseVersion: 1,
        patch: op === 'update' ? { name: 'hack' } : {},
      });
    for (const op of ['update', 'delete'] as const) {
      const foreign = await pushOne(bob, mk(mutation.entityId, op));
      expect(foreign).toMatchObject({ status: 'rejected', code: 'SYNC_ENTITY_NOT_FOUND' });
      expect(foreign).toEqual(await pushOne(bob, mk(uuidv7(), op)));
    }
    expect(await getStay(mutation.entityId)).toMatchObject({
      name: 'Hotel Astoria',
      version: 1,
      deletedAt: null,
    });
    expect((await pull(app, bob.token)).json().changes).toEqual([]);
  });

  it('rejects a create that reuses another user’s stay id without touching it', async () => {
    const tripId = await newTrip(alice);
    const mutation = createStay(tripId);
    await pushOne(alice, mutation);
    const bobTrip = await newTrip(bob);
    const result = await pushOne(bob, createStay(bobTrip, mutation.entityId, { name: 'Mine' }));
    expect(result).toMatchObject({ status: 'rejected', code: 'SYNC_MUTATION_INVALID' });
    expect(await getStay(mutation.entityId)).toMatchObject({
      name: 'Hotel Astoria',
      userId: alice.userId,
    });
  });
});
