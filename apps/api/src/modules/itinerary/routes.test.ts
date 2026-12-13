import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import { getDb } from '../../db/client.js';
import { itineraryItems, tripDays, trips, userSyncState } from '../../db/schema.js';
import { uuidv7 } from '../../lib/uuid.js';
import {
  cleanDb,
  createDay,
  createDestination,
  createItem,
  createTrip,
  makeMutation,
  pull,
  push,
  registerUser,
  type App,
  type TestUser,
} from '../../test/helpers.js';

// Items sync through POST /v1/sync/push and GET /v1/sync/pull; there are no REST routes for them
// (ADR 0012), so these are the endpoint tests for the entity.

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

async function getItem(id: string) {
  const [row] = await getDb().select().from(itineraryItems).where(eq(itineraryItems.id, id));
  return row;
}

interface Setup {
  tripId: string;
  dayId: string;
}

async function setupTrip(user: TestUser, date = '2026-05-10'): Promise<Setup> {
  const tripId = uuidv7();
  const dayId = uuidv7();
  const res = await push(app, user.token, [
    createTrip(tripId, { start_date: date, end_date: date }),
    createDestination(tripId),
    createDay(tripId, date, dayId),
  ]);
  expect(res.json().results.map((r: { status: string }) => r.status)).toEqual([
    'applied',
    'applied',
    'applied',
  ]);
  return { tripId, dayId };
}

describe('itinerary_items push: create', () => {
  it('creates a minimal item with defaults, version 1 and the next server_seq', async () => {
    const { tripId, dayId } = await setupTrip(alice);
    const mutation = createItem(tripId, dayId);
    const result = await pushOne(alice, mutation);
    expect(result).toEqual({ status: 'applied', version: 1, serverSeq: 4 });

    expect(await getItem(mutation.entityId)).toMatchObject({
      userId: alice.userId,
      tripId,
      dayId,
      kind: 'activity',
      title: 'Colosseum',
      startLocal: null,
      startTz: null,
      costMinor: null,
      deletedAt: null,
      version: 1,
    });
  });

  it('stores every field of a fully populated item', async () => {
    const { tripId, dayId } = await setupTrip(alice);
    const mutation = createItem(tripId, dayId, uuidv7(), {
      kind: 'transport',
      description: 'Fast train',
      start_local: '2026-05-10T09:30',
      start_tz: 'Europe/Rome',
      end_local: '2026-05-10T11:00',
      end_tz: 'Europe/Paris',
      duration_minutes: 90,
      location_text: 'Termini',
      cost_minor: 4550,
      cost_currency: 'EUR',
      booking_ref: 'XY12',
      booking_url: 'https://example.com/t',
    });
    expect(await pushOne(alice, mutation)).toMatchObject({ status: 'applied' });
    expect(await getItem(mutation.entityId)).toMatchObject({
      kind: 'transport',
      startLocal: '2026-05-10T09:30',
      startTz: 'Europe/Rome',
      endLocal: '2026-05-10T11:00',
      endTz: 'Europe/Paris',
      durationMinutes: 90,
      locationText: 'Termini',
      costMinor: 4550,
      costCurrency: 'EUR',
      bookingRef: 'XY12',
      bookingUrl: 'https://example.com/t',
    });
  });

  it('stores an uppercase-scheme booking url with a lowercase scheme', async () => {
    const { tripId, dayId } = await setupTrip(alice);
    const mutation = createItem(tripId, dayId, uuidv7(), { booking_url: 'HTTP://Example.com/T' });
    expect(await pushOne(alice, mutation)).toMatchObject({ status: 'applied' });
    expect((await getItem(mutation.entityId))?.bookingUrl).toBe('http://Example.com/T');
  });

  it('creates an idea (no day) and keeps its times', async () => {
    const { tripId } = await setupTrip(alice);
    const mutation = createItem(tripId, null, uuidv7(), {
      start_local: '2026-05-10T09:30',
      start_tz: 'Europe/Rome',
    });
    expect(await pushOne(alice, mutation)).toMatchObject({ status: 'applied' });
    expect(await getItem(mutation.entityId)).toMatchObject({
      dayId: null,
      startLocal: '2026-05-10T09:30',
    });
  });

  it('accepts a child created in the same batch as its trip and day', async () => {
    const tripId = uuidv7();
    const dayId = uuidv7();
    const res = await push(app, alice.token, [
      createTrip(tripId),
      createDay(tripId, '2026-05-10', dayId),
      createItem(tripId, dayId),
    ]);
    expect(res.json().results.map((r: { status: string }) => r.status)).toEqual([
      'applied',
      'applied',
      'applied',
    ]);
  });

  it('rejects invalid input with SYNC_MUTATION_INVALID and writes nothing', async () => {
    const { tripId, dayId } = await setupTrip(alice);
    const bad: Record<string, unknown>[] = [
      { title: '  ' },
      { title: 'x'.repeat(201) },
      { kind: 'hotel' },
      { sort_key: '' },
      { start_local: '2026-05-10T09:30' },
      { start_local: '2026-05-10 09:30', start_tz: 'Europe/Rome' },
      { start_local: '2026-05-10T09:30', start_tz: 'Mars/Olympus' },
      { end_local: '2026-05-10T10:00', end_tz: 'Europe/Rome' },
      {
        start_local: '2026-05-10T10:00',
        start_tz: 'Europe/Rome',
        end_local: '2026-05-10T09:00',
        end_tz: 'Europe/Rome',
      },
      { cost_minor: 100 },
      { cost_minor: -5, cost_currency: 'EUR' },
      { cost_minor: 100, cost_currency: 'eur' },
      { duration_minutes: 0 },
      { booking_url: 'javascript:alert(1)' },
      { user_id: bob.userId },
    ];
    for (const patch of bad) {
      const result = await pushOne(alice, createItem(tripId, dayId, uuidv7(), patch));
      expect(result, JSON.stringify(patch)).toMatchObject({
        status: 'rejected',
        code: 'SYNC_MUTATION_INVALID',
      });
    }
    expect(await getDb().select().from(itineraryItems)).toHaveLength(0);
  });

  it('rejects an end earlier than the start compared as instants across zones', async () => {
    const { tripId, dayId } = await setupTrip(alice);
    const result = await pushOne(
      alice,
      createItem(tripId, dayId, uuidv7(), {
        start_local: '2026-05-10T09:00',
        start_tz: 'Europe/Rome',
        end_local: '2026-05-10T10:00',
        end_tz: 'Asia/Tokyo',
      }),
    );
    expect(result).toMatchObject({ status: 'rejected', code: 'SYNC_MUTATION_INVALID' });
  });

  it('rejects a day from another trip and an unknown day as not found', async () => {
    const a = await setupTrip(alice, '2026-05-10');
    const b = await setupTrip(alice, '2026-06-10');
    const wrongTrip = await pushOne(alice, createItem(a.tripId, b.dayId));
    expect(wrongTrip).toMatchObject({ status: 'rejected', code: 'SYNC_ENTITY_NOT_FOUND' });
    const unknown = await pushOne(alice, createItem(a.tripId, uuidv7()));
    expect(unknown).toMatchObject({ status: 'rejected', code: 'SYNC_ENTITY_NOT_FOUND' });
  });

  it('rejects an unknown trip as not found', async () => {
    const result = await pushOne(alice, createItem(uuidv7(), null));
    expect(result).toMatchObject({ status: 'rejected', code: 'SYNC_ENTITY_NOT_FOUND' });
  });

  it('stores an item created against a deleted day as an idea (rule 3d)', async () => {
    const { tripId, dayId } = await setupTrip(alice);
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
    const mutation = createItem(tripId, dayId);
    expect(await pushOne(alice, mutation)).toMatchObject({ status: 'applied' });
    expect((await getItem(mutation.entityId))?.dayId).toBeNull();
  });

  it('rejects creation under a deleted trip', async () => {
    const { tripId } = await setupTrip(alice);
    await pushOne(
      alice,
      makeMutation({ entityId: tripId, op: 'delete', baseVersion: 1, patch: {} }),
    );
    const result = await pushOne(alice, createItem(tripId, null));
    expect(result).toMatchObject({ status: 'rejected', code: 'SYNC_ENTITY_NOT_FOUND' });
  });
});

describe('itinerary_items push: update', () => {
  async function seeded() {
    const setup = await setupTrip(alice);
    const itemId = uuidv7();
    await pushOne(
      alice,
      createItem(setup.tripId, setup.dayId, itemId, {
        start_local: '2026-05-10T09:00',
        start_tz: 'Europe/Rome',
      }),
    );
    return { ...setup, itemId };
  }

  const update = (itemId: string, patch: Record<string, unknown>, baseVersion = 1) =>
    makeMutation({
      entity: 'itinerary_items',
      entityId: itemId,
      op: 'update',
      patch,
      baseVersion,
    });

  it('applies a partial update and bumps version and server_seq', async () => {
    const { itemId } = await seeded();
    const before = await lastSeq(alice.userId);
    const result = await pushOne(alice, update(itemId, { title: 'Forum', sort_key: 'a1' }));
    expect(result).toEqual({ status: 'applied', version: 2, serverSeq: before + 1 });
    expect(await getItem(itemId)).toMatchObject({
      title: 'Forum',
      sortKey: 'a1',
      startLocal: '2026-05-10T09:00',
    });
  });

  it('clears nullable fields with null', async () => {
    const { itemId } = await seeded();
    await pushOne(alice, update(itemId, { start_local: null, start_tz: null }));
    expect(await getItem(itemId)).toMatchObject({ startLocal: null, startTz: null });
  });

  it('moves an item to ideas and back to a day', async () => {
    const { itemId, dayId } = await seeded();
    await pushOne(alice, update(itemId, { day_id: null }));
    expect((await getItem(itemId))?.dayId).toBeNull();
    await pushOne(alice, update(itemId, { day_id: dayId }, 2));
    expect((await getItem(itemId))?.dayId).toBe(dayId);
  });

  it('rejects moving to another trip’s day or an unknown day', async () => {
    const { itemId } = await seeded();
    const other = await setupTrip(alice, '2026-06-10');
    expect(await pushOne(alice, update(itemId, { day_id: other.dayId }))).toMatchObject({
      status: 'rejected',
      code: 'SYNC_ENTITY_NOT_FOUND',
    });
    expect(await pushOne(alice, update(itemId, { day_id: uuidv7() }))).toMatchObject({
      status: 'rejected',
      code: 'SYNC_ENTITY_NOT_FOUND',
    });
  });

  it('validates cross-field rules against the stored row (end before stored start)', async () => {
    const { itemId } = await seeded();
    const result = await pushOne(
      alice,
      update(itemId, { end_local: '2026-05-10T08:00', end_tz: 'Europe/Rome' }),
    );
    expect(result).toMatchObject({ status: 'rejected', code: 'SYNC_MUTATION_INVALID' });
    expect((await getItem(itemId))?.version).toBe(1);
  });

  it('rejects clearing the start while an end is stored', async () => {
    const { itemId } = await seeded();
    await pushOne(alice, update(itemId, { end_local: '2026-05-10T10:00', end_tz: 'Europe/Rome' }));
    const result = await pushOne(alice, update(itemId, { start_local: null, start_tz: null }, 2));
    expect(result).toMatchObject({ status: 'rejected', code: 'SYNC_MUTATION_INVALID' });
  });

  it('rejects a half cost pair against the stored row, and trip_id changes', async () => {
    const { itemId, tripId } = await seeded();
    expect(await pushOne(alice, update(itemId, { cost_minor: 5 }))).toMatchObject({
      status: 'rejected',
    });
    expect(await pushOne(alice, update(itemId, { trip_id: tripId }))).toMatchObject({
      status: 'rejected',
      code: 'SYNC_MUTATION_INVALID',
    });
    expect(await pushOne(alice, update(itemId, {}))).toMatchObject({ status: 'rejected' });
  });

  it('returns a conflict with the current wire row for a stale base_version', async () => {
    const { itemId, tripId, dayId } = await seeded();
    await pushOne(alice, update(itemId, { title: 'Server' }));
    const result = await pushOne(alice, update(itemId, { title: 'Mine' }, 1));
    expect(result).toMatchObject({
      status: 'conflict',
      current: {
        id: itemId,
        trip_id: tripId,
        day_id: dayId,
        title: 'Server',
        version: 2,
        deleted_at: null,
      },
    });
    expect(result['current']).not.toHaveProperty('user_id');
    expect((await getItem(itemId))?.title).toBe('Server');
  });

  it('treats an edit of a deleted item as a conflict carrying the tombstone', async () => {
    const { itemId } = await seeded();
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
    const result = await pushOne(alice, update(itemId, { title: 'Zombie' }, 2));
    expect(result.status).toBe('conflict');
    expect((result['current'] as { deleted_at: string | null }).deleted_at).not.toBeNull();
  });
});

describe('itinerary_items push: delete', () => {
  it('soft-deletes an item, idempotently, and conflicts on a stale version', async () => {
    const { tripId, dayId } = await setupTrip(alice);
    const itemId = uuidv7();
    await pushOne(alice, createItem(tripId, dayId, itemId));
    await pushOne(
      alice,
      makeMutation({
        entity: 'itinerary_items',
        entityId: itemId,
        op: 'update',
        patch: { title: 'New' },
        baseVersion: 1,
      }),
    );
    const del = (baseVersion: number) =>
      makeMutation({
        entity: 'itinerary_items',
        entityId: itemId,
        op: 'delete',
        baseVersion,
        patch: {},
      });
    expect((await pushOne(alice, del(1))).status).toBe('conflict');
    expect((await getItem(itemId))?.deletedAt).toBeNull();

    const first = await pushOne(alice, del(2));
    expect(first).toMatchObject({ status: 'applied', version: 3 });
    expect((await getItem(itemId))?.deletedAt).not.toBeNull();
    expect(await pushOne(alice, del(2))).toEqual(first);
  });
});

describe('itinerary_items idempotency', () => {
  it('replaying a create returns the stored result without a second row or seq', async () => {
    const { tripId, dayId } = await setupTrip(alice);
    const mutation = createItem(tripId, dayId);
    const first = await pushOne(alice, mutation);
    const seq = await lastSeq(alice.userId);
    expect(await pushOne(alice, mutation)).toEqual(first);
    expect(await lastSeq(alice.userId)).toBe(seq);
    expect(await getDb().select().from(itineraryItems)).toHaveLength(1);
  });

  it('a create with a new mutation_id for an existing id is treated as an applied replay', async () => {
    const { tripId, dayId } = await setupTrip(alice);
    const itemId = uuidv7();
    const first = await pushOne(alice, createItem(tripId, dayId, itemId));
    const again = await pushOne(alice, createItem(tripId, dayId, itemId, { title: 'Other' }));
    expect(again).toEqual(first);
    expect((await getItem(itemId))?.title).toBe('Colosseum');
  });

  it('replaying an update does not bump the version twice', async () => {
    const { tripId, dayId } = await setupTrip(alice);
    const itemId = uuidv7();
    await pushOne(alice, createItem(tripId, dayId, itemId));
    const mutation = makeMutation({
      entity: 'itinerary_items',
      entityId: itemId,
      op: 'update',
      patch: { title: 'Once' },
      baseVersion: 1,
    });
    const first = await pushOne(alice, mutation);
    expect(await pushOne(alice, mutation)).toEqual(first);
    expect((await getItem(itemId))?.version).toBe(2);
  });
});

describe('itinerary_items cross-user access', () => {
  let tripId: string;
  let dayId: string;
  let itemId: string;

  beforeEach(async () => {
    ({ tripId, dayId } = await setupTrip(alice));
    itemId = uuidv7();
    await pushOne(alice, createItem(tripId, dayId, itemId));
  });

  it('rejects creating an item under another user’s trip or day', async () => {
    expect(await pushOne(bob, createItem(tripId, null))).toMatchObject({
      status: 'rejected',
      code: 'SYNC_ENTITY_NOT_FOUND',
    });
    const bobTrip = uuidv7();
    await pushOne(bob, createTrip(bobTrip));
    expect(await pushOne(bob, createItem(bobTrip, dayId))).toMatchObject({
      status: 'rejected',
      code: 'SYNC_ENTITY_NOT_FOUND',
    });
    expect(await getDb().select().from(itineraryItems)).toHaveLength(1);
  });

  it('rejects updating or deleting another user’s item as not found, leaving it unchanged', async () => {
    const upd = await pushOne(
      bob,
      makeMutation({
        entity: 'itinerary_items',
        entityId: itemId,
        op: 'update',
        patch: { title: 'Hacked' },
        baseVersion: 1,
      }),
    );
    expect(upd).toMatchObject({ status: 'rejected', code: 'SYNC_ENTITY_NOT_FOUND' });
    const del = await pushOne(
      bob,
      makeMutation({
        entity: 'itinerary_items',
        entityId: itemId,
        op: 'delete',
        baseVersion: 1,
        patch: {},
      }),
    );
    expect(del).toMatchObject({ status: 'rejected', code: 'SYNC_ENTITY_NOT_FOUND' });
    expect(await getItem(itemId)).toMatchObject({
      title: 'Colosseum',
      userId: alice.userId,
      version: 1,
      deletedAt: null,
    });
  });

  it('does not leak existence: an unknown id and another user’s id give the same result', async () => {
    const mk = (id: string) =>
      makeMutation({
        entity: 'itinerary_items',
        entityId: id,
        op: 'update',
        patch: { title: 'x' },
        baseVersion: 1,
      });
    expect(await pushOne(bob, mk(itemId))).toEqual(await pushOne(bob, mk(uuidv7())));
  });

  it('rejects a create that reuses another user’s item id without touching it', async () => {
    const bobTrip = uuidv7();
    await pushOne(bob, createTrip(bobTrip));
    const result = await pushOne(bob, createItem(bobTrip, null, itemId, { title: 'Mine' }));
    expect(result).toMatchObject({ status: 'rejected', code: 'SYNC_MUTATION_INVALID' });
    expect(await getItem(itemId)).toMatchObject({ title: 'Colosseum', userId: alice.userId });
  });

  it('never returns another user’s items from pull', async () => {
    const res = (await pull(app, bob.token)).json();
    expect(res).toEqual({ changes: [], nextCursor: 0, hasMore: false });
  });
});

describe('itinerary_items auth and validation', () => {
  it('returns 401 without a token', async () => {
    const res = await push(app, undefined, [createItem(uuidv7(), null)]);
    expect(res.statusCode).toBe(401);
  });

  it('returns 400 for a malformed entity id', async () => {
    const res = await push(app, alice.token, [
      { ...createItem(uuidv7(), null), entityId: 'not-a-uuid' },
    ]);
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION_FAILED');
  });
});

describe('rule 3d: removed days and deleted trips', () => {
  it('moves live items of a deleted day to ideas with a version bump and new server_seq', async () => {
    const { tripId, dayId } = await setupTrip(alice);
    const timed = uuidv7();
    const untimed = uuidv7();
    await push(app, alice.token, [
      createItem(tripId, dayId, timed, {
        start_local: '2026-05-10T09:30',
        start_tz: 'Europe/Rome',
      }),
      createItem(tripId, dayId, untimed, { sort_key: 'a1' }),
    ]);
    const before = await lastSeq(alice.userId);

    const result = await pushOne(
      alice,
      makeMutation({
        entity: 'trip_days',
        entityId: dayId,
        op: 'delete',
        baseVersion: 1,
        patch: {},
      }),
    );
    expect(result).toMatchObject({ status: 'applied', version: 2 });

    const a = await getItem(timed);
    const b = await getItem(untimed);
    expect(a).toMatchObject({ dayId: null, version: 2, deletedAt: null });
    // Times are kept so moving the idea back restores them (3c).
    expect(a).toMatchObject({ startLocal: '2026-05-10T09:30', startTz: 'Europe/Rome' });
    expect(b).toMatchObject({ dayId: null, version: 2, deletedAt: null });
    expect(a?.serverSeq).toBeGreaterThan(before);
    expect(b?.serverSeq).toBeGreaterThan(before);
    expect(a?.serverSeq).not.toBe(b?.serverSeq);

    // Devices pull the moves.
    const { changes } = (await pull(app, alice.token, `?cursor=${before}`)).json();
    const pulled = changes
      .filter((c: { entity: string }) => c.entity === 'itinerary_items')
      .map((c: { row: { id: string; day_id: string | null } }) => [c.row.id, c.row.day_id]);
    expect(pulled).toEqual(
      expect.arrayContaining([
        [timed, null],
        [untimed, null],
      ]),
    );
  });

  it('does not touch items of other days or already-deleted items', async () => {
    const { tripId, dayId } = await setupTrip(alice);
    const otherDay = uuidv7();
    await pushOne(alice, createDay(tripId, '2026-05-11', otherDay));
    const keep = uuidv7();
    const gone = uuidv7();
    await push(app, alice.token, [
      createItem(tripId, otherDay, keep),
      createItem(tripId, dayId, gone),
    ]);
    await pushOne(
      alice,
      makeMutation({
        entity: 'itinerary_items',
        entityId: gone,
        op: 'delete',
        baseVersion: 1,
        patch: {},
      }),
    );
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
    expect(await getItem(keep)).toMatchObject({ dayId: otherDay, version: 1 });
    expect(await getItem(gone)).toMatchObject({ dayId, version: 2 });
  });

  it('lets a device’s own stale-version move to ideas conflict, with both sides already at day_id null', async () => {
    const { tripId, dayId } = await setupTrip(alice);
    const itemId = uuidv7();
    await pushOne(alice, createItem(tripId, dayId, itemId));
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
    const result = await pushOne(
      alice,
      makeMutation({
        entity: 'itinerary_items',
        entityId: itemId,
        op: 'update',
        patch: { day_id: null },
        baseVersion: 1,
      }),
    );
    expect(result).toMatchObject({ status: 'conflict', current: { day_id: null, version: 2 } });
  });

  it('cascades a trip delete to its items as tombstones with their own server_seq', async () => {
    const { tripId, dayId } = await setupTrip(alice);
    const onDay = uuidv7();
    const idea = uuidv7();
    await push(app, alice.token, [
      createItem(tripId, dayId, onDay),
      createItem(tripId, null, idea, { sort_key: 'a1' }),
    ]);
    const before = await lastSeq(alice.userId);

    const result = await pushOne(
      alice,
      makeMutation({ entityId: tripId, op: 'delete', baseVersion: 1, patch: {} }),
    );
    expect(result).toMatchObject({ status: 'applied', version: 2 });

    const rows = [await getItem(onDay), await getItem(idea)];
    for (const row of rows) {
      expect(row?.deletedAt).not.toBeNull();
      expect(row?.version).toBe(2);
      expect(row?.serverSeq).toBeGreaterThan(before);
    }
    expect(new Set(rows.map((r) => r?.serverSeq)).size).toBe(2);
    // Items are not turned into ideas by a trip delete: they keep their day reference.
    expect(rows[0]?.dayId).toBe(dayId);
    const [day] = await getDb().select().from(tripDays).where(eq(tripDays.id, dayId));
    expect(day?.deletedAt).not.toBeNull();
    const [trip] = await getDb().select().from(trips).where(eq(trips.id, tripId));
    expect(trip?.deletedAt).not.toBeNull();
  });
});

describe('itinerary_items pull', () => {
  it('includes items in the wire format ordered by the shared server_seq, without user_id', async () => {
    const { tripId, dayId } = await setupTrip(alice);
    const itemId = uuidv7();
    await pushOne(
      alice,
      createItem(tripId, dayId, itemId, {
        start_local: '2026-05-10T09:30',
        start_tz: 'Europe/Rome',
        cost_minor: 1800,
        cost_currency: 'EUR',
      }),
    );
    const { changes } = (await pull(app, alice.token)).json();
    expect(changes.map((c: { entity: string }) => c.entity)).toEqual([
      'trips',
      'destinations',
      'trip_days',
      'itinerary_items',
    ]);
    const item = changes[3];
    expect(item.serverSeq).toBe(4);
    expect(item.row).toEqual({
      id: itemId,
      trip_id: tripId,
      day_id: dayId,
      kind: 'activity',
      title: 'Colosseum',
      description: null,
      start_local: '2026-05-10T09:30',
      start_tz: 'Europe/Rome',
      end_local: null,
      end_tz: null,
      duration_minutes: null,
      location_text: null,
      cost_minor: 1800,
      cost_currency: 'EUR',
      booking_ref: null,
      booking_url: null,
      sort_key: 'a0',
      version: 1,
      server_seq: 4,
      created_at: expect.any(String),
      updated_at: expect.any(String),
      deleted_at: null,
    });
  });

  it('paginates across tables and loses or repeats nothing with items in the mix', async () => {
    const { tripId, dayId } = await setupTrip(alice);
    const ids = Array.from({ length: 5 }, () => uuidv7());
    await push(
      app,
      alice.token,
      ids.map((id, i) => createItem(tripId, dayId, id, { sort_key: `a${i}` })),
    );

    const seen: string[] = [];
    let cursor = 0;
    for (let guard = 0; guard < 20; guard += 1) {
      const page = (await pull(app, alice.token, `?cursor=${cursor}&limit=3`)).json();
      for (const change of page.changes) seen.push(`${change.entity}:${change.row.id}`);
      cursor = page.nextCursor;
      if (!page.hasMore) break;
    }
    expect(seen).toHaveLength(3 + 5);
    expect(new Set(seen).size).toBe(8);
    for (const id of ids) expect(seen).toContain(`itinerary_items:${id}`);
  });

  it('shows an updated item only at its latest seq and tombstones with deleted_at', async () => {
    const { tripId, dayId } = await setupTrip(alice);
    const itemId = uuidv7();
    await pushOne(alice, createItem(tripId, dayId, itemId));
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
    const { changes } = (await pull(app, alice.token)).json();
    const items = changes.filter((c: { entity: string }) => c.entity === 'itinerary_items');
    expect(items).toHaveLength(1);
    expect(items[0].row).toMatchObject({ id: itemId, version: 2 });
    expect(items[0].row.deleted_at).not.toBeNull();
  });
});

describe('database constraints (defence in depth behind the applier)', () => {
  it('rejects rows that break the CHECK constraints', async () => {
    const { tripId } = await setupTrip(alice);
    const base = {
      id: uuidv7(),
      userId: alice.userId,
      tripId,
      kind: 'activity',
      title: 'x',
      sortKey: 'a0',
    };
    const db = getDb();
    const attempts: Array<Partial<typeof itineraryItems.$inferInsert>> = [
      { kind: 'hotel' },
      { startLocal: '2026-05-10T09:30' },
      { startLocal: 'nonsense', startTz: 'Europe/Rome' },
      { endLocal: '2026-05-10T09:30', endTz: 'Europe/Rome' },
      { costMinor: 5 },
      { costMinor: -1, costCurrency: 'EUR' },
      { durationMinutes: 0 },
      { bookingUrl: 'ftp://x.example' },
    ];
    for (const extra of attempts) {
      await expect(
        db.insert(itineraryItems).values({ ...base, id: uuidv7(), ...extra }),
        JSON.stringify(extra),
      ).rejects.toThrow();
    }
  });
});
