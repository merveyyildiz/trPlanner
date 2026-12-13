import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import { getDb } from '../../db/client.js';
import {
  destinations,
  processedMutations,
  tripDays,
  trips,
  userSyncState,
} from '../../db/schema.js';
import { uuidv7 } from '../../lib/uuid.js';
import {
  cleanDb,
  createDay,
  createDestination,
  createTrip,
  makeMutation,
  pull,
  push,
  registerUser,
  type App,
  type TestUser,
} from '../../test/helpers.js';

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

async function lastSeq(userId: string): Promise<number> {
  const [row] = await getDb().select().from(userSyncState).where(eq(userSyncState.userId, userId));
  return row?.lastSeq ?? -1;
}

async function pushOne(user: TestUser, mutation: unknown) {
  const res = await push(app, user.token, [mutation]);
  expect(res.statusCode).toBe(200);
  return res.json().results[0] as Record<string, unknown>;
}

describe('POST /v1/sync/push', () => {
  describe('create', () => {
    it('applies a trip create with version 1 and the next server_seq', async () => {
      const mutation = createTrip(uuidv7(), { start_date: '2026-05-01', end_date: '2026-05-03' });
      const result = await pushOne(alice, mutation);

      expect(result).toEqual({ status: 'applied', version: 1, serverSeq: 1 });
      const [row] = await getDb().select().from(trips).where(eq(trips.id, mutation.entityId));
      expect(row).toMatchObject({
        userId: alice.userId,
        name: 'Budapest',
        startDate: '2026-05-01',
        endDate: '2026-05-03',
        primaryTimezone: 'Europe/Budapest',
        version: 1,
        serverSeq: 1,
        deletedAt: null,
      });
    });

    it('takes user_id from the session, never from the patch', async () => {
      const mutation = createTrip(uuidv7(), { user_id: bob.userId });
      const result = await pushOne(alice, mutation);
      expect(result).toMatchObject({ status: 'rejected', code: 'SYNC_MUTATION_INVALID' });
      const rows = await getDb().select().from(trips);
      expect(rows).toHaveLength(0);
    });

    it('accepts a child created in the same batch as its parent', async () => {
      const tripId = uuidv7();
      const res = await push(app, alice.token, [
        createTrip(tripId, { start_date: '2026-05-01', end_date: '2026-05-02' }),
        createDestination(tripId),
        createDay(tripId, '2026-05-01'),
        createDay(tripId, '2026-05-02'),
      ]);
      expect(res.statusCode).toBe(200);
      const results = res.json().results as { status: string; serverSeq: number }[];
      expect(results.map((r) => r.status)).toEqual(['applied', 'applied', 'applied', 'applied']);
      expect(results.map((r) => r.serverSeq)).toEqual([1, 2, 3, 4]);
    });

    it('rejects an end date before the start date with TRIP_INVALID_DATES', async () => {
      const result = await pushOne(
        alice,
        createTrip(uuidv7(), { start_date: '2026-05-03', end_date: '2026-05-01' }),
      );
      expect(result).toMatchObject({ status: 'rejected', code: 'TRIP_INVALID_DATES' });
    });

    it('rejects an invalid timezone, an empty name and a bad country code', async () => {
      for (const patch of [
        { primary_timezone: 'Mars/Olympus' },
        { name: '   ' },
        { name: 'x'.repeat(201) },
      ]) {
        const result = await pushOne(alice, createTrip(uuidv7(), patch));
        expect(result).toMatchObject({ status: 'rejected', code: 'SYNC_MUTATION_INVALID' });
      }
      const tripId = uuidv7();
      await pushOne(alice, createTrip(tripId));
      const badCountry = await pushOne(
        alice,
        createDestination(tripId, uuidv7(), { country_code: 'hun' }),
      );
      expect(badCountry).toMatchObject({ status: 'rejected', code: 'SYNC_MUTATION_INVALID' });
      const badLat = await pushOne(alice, createDestination(tripId, uuidv7(), { lat: 91 }));
      expect(badLat).toMatchObject({ status: 'rejected', code: 'SYNC_MUTATION_INVALID' });
    });

    it('rejects a second live day on the same date', async () => {
      const tripId = uuidv7();
      await pushOne(alice, createTrip(tripId));
      await pushOne(alice, createDay(tripId, '2026-05-01'));
      const dup = await pushOne(alice, createDay(tripId, '2026-05-01'));
      expect(dup).toMatchObject({ status: 'rejected', code: 'SYNC_MUTATION_INVALID' });
    });

    it('rejects a day whose destination belongs to another trip', async () => {
      const tripA = uuidv7();
      const tripB = uuidv7();
      const destinationOfB = uuidv7();
      await push(app, alice.token, [
        createTrip(tripA),
        createTrip(tripB),
        createDestination(tripB, destinationOfB),
      ]);
      const result = await pushOne(
        alice,
        createDay(tripA, '2026-05-01', uuidv7(), { destination_id: destinationOfB }),
      );
      expect(result).toMatchObject({ status: 'rejected', code: 'SYNC_ENTITY_NOT_FOUND' });
    });

    it('rejects a child whose parent trip does not exist', async () => {
      const result = await pushOne(alice, createDestination(uuidv7()));
      expect(result).toMatchObject({ status: 'rejected', code: 'SYNC_ENTITY_NOT_FOUND' });
    });
  });

  describe('idempotency', () => {
    it('returns the stored result when the same mutation_id is replayed, without re-applying', async () => {
      const mutation = createTrip();
      const first = await pushOne(alice, mutation);
      const second = await pushOne(alice, mutation);

      expect(second).toEqual(first);
      expect(await lastSeq(alice.userId)).toBe(1);
      expect(await getDb().select().from(trips)).toHaveLength(1);
      expect(await getDb().select().from(processedMutations)).toHaveLength(1);
    });

    it('replays an update without bumping the version twice', async () => {
      const tripId = uuidv7();
      await pushOne(alice, createTrip(tripId));
      const update = makeMutation({
        entityId: tripId,
        op: 'update',
        patch: { name: 'Vienna' },
        baseVersion: 1,
      });
      const first = await pushOne(alice, update);
      const second = await pushOne(alice, update);
      expect(first).toMatchObject({ status: 'applied', version: 2 });
      expect(second).toEqual(first);
      const [row] = await getDb().select().from(trips).where(eq(trips.id, tripId));
      expect(row?.version).toBe(2);
    });

    it('replays a conflict and a rejection with the stored result and no new server_seq', async () => {
      const tripId = uuidv7();
      await pushOne(alice, createTrip(tripId));
      const stale = makeMutation({
        entityId: tripId,
        op: 'update',
        patch: { name: 'Stale' },
        baseVersion: 0,
      });
      const bad = createTrip(uuidv7(), { name: '' });

      const firstStale = await pushOne(alice, stale);
      const firstBad = await pushOne(alice, bad);
      expect(await pushOne(alice, stale)).toEqual(firstStale);
      expect(await pushOne(alice, bad)).toEqual(firstBad);
      expect(await lastSeq(alice.userId)).toBe(1);
    });

    it('does not let one user replay hit another user’s mutation_id', async () => {
      const mutationId = uuidv7();
      const a = await pushOne(alice, { ...createTrip(), mutationId });
      const b = await pushOne(bob, { ...createTrip(), mutationId });
      expect(a).toMatchObject({ status: 'applied' });
      expect(b).toMatchObject({ status: 'applied', serverSeq: 1 });
    });

    it('applies two concurrent pushes from one user with distinct, gapless server_seq values', async () => {
      const mutations = Array.from({ length: 6 }, () => createTrip());
      const responses = await Promise.all(mutations.map((m) => push(app, alice.token, [m])));
      const seqs = responses
        .map((r) => (r.json().results[0] as { serverSeq: number }).serverSeq)
        .sort((x, y) => x - y);
      expect(seqs).toEqual([1, 2, 3, 4, 5, 6]);
    });

    it('applies a mutation once when the same push is sent concurrently', async () => {
      const mutation = createTrip();
      const [a, b] = await Promise.all([
        push(app, alice.token, [mutation]),
        push(app, alice.token, [mutation]),
      ]);
      expect(a.json().results[0]).toEqual(b.json().results[0]);
      expect(await getDb().select().from(trips)).toHaveLength(1);
      expect(await lastSeq(alice.userId)).toBe(1);
    });
  });

  describe('update', () => {
    it('applies with the correct base_version and increments version and server_seq', async () => {
      const tripId = uuidv7();
      await pushOne(alice, createTrip(tripId));
      const result = await pushOne(
        alice,
        makeMutation({
          entityId: tripId,
          op: 'update',
          patch: { name: 'Vienna', cover_url: 'https://example.com/a.jpg' },
          baseVersion: 1,
          baseSnapshot: { name: 'Budapest' },
        }),
      );
      expect(result).toEqual({ status: 'applied', version: 2, serverSeq: 2 });
      const [row] = await getDb().select().from(trips).where(eq(trips.id, tripId));
      expect(row).toMatchObject({
        name: 'Vienna',
        coverUrl: 'https://example.com/a.jpg',
        primaryTimezone: 'Europe/Budapest',
      });
    });

    it('can clear a nullable field by sending null', async () => {
      const tripId = uuidv7();
      await pushOne(alice, createTrip(tripId, { cover_url: 'https://example.com/a.jpg' }));
      await pushOne(
        alice,
        makeMutation({
          entityId: tripId,
          op: 'update',
          patch: { cover_url: null },
          baseVersion: 1,
        }),
      );
      const [row] = await getDb().select().from(trips).where(eq(trips.id, tripId));
      expect(row?.coverUrl).toBeNull();
    });

    it('returns a conflict with the current row for a stale base_version and changes nothing', async () => {
      const tripId = uuidv7();
      await pushOne(alice, createTrip(tripId));
      await pushOne(
        alice,
        makeMutation({ entityId: tripId, op: 'update', patch: { name: 'Server' }, baseVersion: 1 }),
      );

      const result = await pushOne(
        alice,
        makeMutation({ entityId: tripId, op: 'update', patch: { name: 'Mine' }, baseVersion: 1 }),
      );
      expect(result).toMatchObject({
        status: 'conflict',
        current: { id: tripId, name: 'Server', version: 2, server_seq: 2, deleted_at: null },
      });
      const [row] = await getDb().select().from(trips).where(eq(trips.id, tripId));
      expect(row).toMatchObject({ name: 'Server', version: 2 });
    });

    it('checks the merged date range, not just the patch', async () => {
      const tripId = uuidv7();
      await pushOne(
        alice,
        createTrip(tripId, { start_date: '2026-05-10', end_date: '2026-05-12' }),
      );
      const result = await pushOne(
        alice,
        makeMutation({
          entityId: tripId,
          op: 'update',
          patch: { end_date: '2026-05-01' },
          baseVersion: 1,
        }),
      );
      expect(result).toMatchObject({ status: 'rejected', code: 'TRIP_INVALID_DATES' });
    });

    it('rejects an empty patch and immutable fields', async () => {
      const tripId = uuidv7();
      const dayId = uuidv7();
      await push(app, alice.token, [createTrip(tripId), createDay(tripId, '2026-05-01', dayId)]);

      const empty = await pushOne(
        alice,
        makeMutation({ entityId: tripId, op: 'update', patch: {}, baseVersion: 1 }),
      );
      expect(empty).toMatchObject({ status: 'rejected', code: 'SYNC_MUTATION_INVALID' });

      const moveDay = await pushOne(
        alice,
        makeMutation({
          entity: 'trip_days',
          entityId: dayId,
          op: 'update',
          patch: { date: '2026-05-09' },
          baseVersion: 1,
        }),
      );
      expect(moveDay).toMatchObject({ status: 'rejected', code: 'SYNC_MUTATION_INVALID' });
    });

    it('updates a day title and destination, and rejects a destination from elsewhere', async () => {
      const tripId = uuidv7();
      const destinationId = uuidv7();
      const dayId = uuidv7();
      await push(app, alice.token, [
        createTrip(tripId),
        createDestination(tripId, destinationId),
        createDay(tripId, '2026-05-01', dayId),
      ]);
      const ok = await pushOne(
        alice,
        makeMutation({
          entity: 'trip_days',
          entityId: dayId,
          op: 'update',
          patch: { title: 'Arrival', destination_id: destinationId },
          baseVersion: 1,
        }),
      );
      expect(ok).toMatchObject({ status: 'applied', version: 2 });

      const bad = await pushOne(
        alice,
        makeMutation({
          entity: 'trip_days',
          entityId: dayId,
          op: 'update',
          patch: { destination_id: uuidv7() },
          baseVersion: 2,
        }),
      );
      expect(bad).toMatchObject({ status: 'rejected', code: 'SYNC_ENTITY_NOT_FOUND' });
    });

    it('treats an edit of a deleted row as a conflict carrying the tombstone', async () => {
      const tripId = uuidv7();
      await pushOne(alice, createTrip(tripId));
      await pushOne(
        alice,
        makeMutation({ entityId: tripId, op: 'delete', baseVersion: 1, patch: {} }),
      );
      const result = await pushOne(
        alice,
        makeMutation({ entityId: tripId, op: 'update', patch: { name: 'Zombie' }, baseVersion: 2 }),
      );
      expect(result.status).toBe('conflict');
      expect((result['current'] as { deleted_at: string | null }).deleted_at).not.toBeNull();
    });
  });

  describe('delete', () => {
    it('soft-deletes the trip and cascades tombstones to destinations and days', async () => {
      const tripId = uuidv7();
      const destinationId = uuidv7();
      const dayId = uuidv7();
      await push(app, alice.token, [
        createTrip(tripId),
        createDestination(tripId, destinationId),
        createDay(tripId, '2026-05-01', dayId),
      ]);

      const result = await pushOne(
        alice,
        makeMutation({ entityId: tripId, op: 'delete', baseVersion: 1, patch: {} }),
      );
      expect(result).toMatchObject({ status: 'applied', version: 2 });

      const db = getDb();
      const [trip] = await db.select().from(trips).where(eq(trips.id, tripId));
      const [destination] = await db
        .select()
        .from(destinations)
        .where(eq(destinations.id, destinationId));
      const [day] = await db.select().from(tripDays).where(eq(tripDays.id, dayId));
      for (const row of [trip, destination, day]) {
        expect(row?.deletedAt).not.toBeNull();
        expect(row?.version).toBe(2);
      }
      // Each tombstone has its own seq above the creates (1..3), so devices pull all of them.
      const seqs = [trip?.serverSeq, destination?.serverSeq, day?.serverSeq];
      expect(new Set(seqs).size).toBe(3);
      expect(Math.min(...(seqs as number[]))).toBeGreaterThan(3);
    });

    it('is idempotent for an already-deleted row and does not bump the version', async () => {
      const tripId = uuidv7();
      await pushOne(alice, createTrip(tripId));
      const first = await pushOne(
        alice,
        makeMutation({ entityId: tripId, op: 'delete', baseVersion: 1, patch: {} }),
      );
      const second = await pushOne(
        alice,
        makeMutation({ entityId: tripId, op: 'delete', baseVersion: 1, patch: {} }),
      );
      expect(second).toEqual(first);
    });

    it('returns a conflict when deleting with a stale base_version', async () => {
      const tripId = uuidv7();
      await pushOne(alice, createTrip(tripId));
      await pushOne(
        alice,
        makeMutation({ entityId: tripId, op: 'update', patch: { name: 'New' }, baseVersion: 1 }),
      );
      const result = await pushOne(
        alice,
        makeMutation({ entityId: tripId, op: 'delete', baseVersion: 1, patch: {} }),
      );
      expect(result.status).toBe('conflict');
      const [row] = await getDb().select().from(trips).where(eq(trips.id, tripId));
      expect(row?.deletedAt).toBeNull();
    });

    it('allows a new day on a date after the old day was deleted', async () => {
      const tripId = uuidv7();
      const dayId = uuidv7();
      await push(app, alice.token, [createTrip(tripId), createDay(tripId, '2026-05-01', dayId)]);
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
      const again = await pushOne(alice, createDay(tripId, '2026-05-01'));
      expect(again).toMatchObject({ status: 'applied' });
    });
  });

  describe('cross-user access', () => {
    let tripId: string;
    let destinationId: string;

    beforeEach(async () => {
      tripId = uuidv7();
      destinationId = uuidv7();
      await push(app, alice.token, [createTrip(tripId), createDestination(tripId, destinationId)]);
    });

    it('rejects an update of another user’s entity as not found and leaves it unchanged', async () => {
      const result = await pushOne(
        bob,
        makeMutation({ entityId: tripId, op: 'update', patch: { name: 'Hacked' }, baseVersion: 1 }),
      );
      expect(result).toMatchObject({ status: 'rejected', code: 'SYNC_ENTITY_NOT_FOUND' });
      const [row] = await getDb().select().from(trips).where(eq(trips.id, tripId));
      expect(row).toMatchObject({ name: 'Budapest', version: 1, userId: alice.userId });
    });

    it('rejects a delete of another user’s entity as not found', async () => {
      const result = await pushOne(
        bob,
        makeMutation({
          entity: 'destinations',
          entityId: destinationId,
          op: 'delete',
          baseVersion: 1,
          patch: {},
        }),
      );
      expect(result).toMatchObject({ status: 'rejected', code: 'SYNC_ENTITY_NOT_FOUND' });
      const [row] = await getDb()
        .select()
        .from(destinations)
        .where(eq(destinations.id, destinationId));
      expect(row?.deletedAt).toBeNull();
    });

    it('rejects creating a child under another user’s trip', async () => {
      const result = await pushOne(bob, createDestination(tripId));
      expect(result).toMatchObject({ status: 'rejected', code: 'SYNC_ENTITY_NOT_FOUND' });
      const rows = await getDb()
        .select()
        .from(destinations)
        .where(and(eq(destinations.userId, bob.userId)));
      expect(rows).toHaveLength(0);
    });

    it('rejects a create that reuses an id owned by another user without touching that row', async () => {
      const result = await pushOne(bob, createTrip(tripId, { name: 'Mine now' }));
      expect(result).toMatchObject({ status: 'rejected', code: 'SYNC_MUTATION_INVALID' });
      const [row] = await getDb().select().from(trips).where(eq(trips.id, tripId));
      expect(row).toMatchObject({ name: 'Budapest', userId: alice.userId });
    });

    it('does not leak existence: unknown ids and other users’ ids get the same result', async () => {
      const other = await pushOne(
        bob,
        makeMutation({ entityId: tripId, op: 'update', patch: { name: 'x' }, baseVersion: 1 }),
      );
      const unknown = await pushOne(
        bob,
        makeMutation({ entityId: uuidv7(), op: 'update', patch: { name: 'x' }, baseVersion: 1 }),
      );
      expect(other).toEqual(unknown);
    });
  });

  describe('database CHECK violation (savepoint per mutation)', () => {
    // A CHECK that Zod does not mirror must reject one mutation, not 500 the whole batch.
    beforeAll(async () => {
      await getDb().execute(
        sql`ALTER TABLE trips ADD CONSTRAINT trips_test_only_check CHECK (name <> 'violates-check')`,
      );
    });

    afterAll(async () => {
      await getDb().execute(sql`ALTER TABLE trips DROP CONSTRAINT IF EXISTS trips_test_only_check`);
    });

    it('rejects only the violating mutation, replays identically and leaves no seq gap', async () => {
      const [a, bad, c] = [uuidv7(), uuidv7(), uuidv7()];
      const mutations = [createTrip(a), createTrip(bad, { name: 'violates-check' }), createTrip(c)];

      const res = await push(app, alice.token, mutations);
      expect(res.statusCode).toBe(200);
      const results = res.json().results as Record<string, unknown>[];
      expect(results[0]).toEqual({ status: 'applied', version: 1, serverSeq: 1 });
      expect(results[1]).toMatchObject({ status: 'rejected', code: 'SYNC_MUTATION_INVALID' });
      expect(results[1]?.message).toBe('violates a data rule');
      expect(results[2]).toEqual({ status: 'applied', version: 1, serverSeq: 2 });

      const stored = await getDb().select({ id: trips.id }).from(trips);
      expect(stored.map((row) => row.id).sort()).toEqual([a, c].sort());
      expect(await lastSeq(alice.userId)).toBe(2);

      const replay = await push(app, alice.token, mutations);
      expect(replay.statusCode).toBe(200);
      expect(replay.json().results).toEqual(results);
      expect(await lastSeq(alice.userId)).toBe(2);
    });
  });

  describe('request validation and auth', () => {
    it('returns 401 without a token', async () => {
      const res = await push(app, undefined, [createTrip()]);
      expect(res.statusCode).toBe(401);
      expect(res.json().error.code).toBe('UNAUTHORIZED');
    });

    it('returns 400 VALIDATION_FAILED for an empty mutations array', async () => {
      const res = await push(app, alice.token, []);
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe('VALIDATION_FAILED');
    });

    it('returns 400 for more than 100 mutations', async () => {
      const res = await push(
        app,
        alice.token,
        Array.from({ length: 101 }, () => createTrip()),
      );
      expect(res.statusCode).toBe(400);
    });

    it('returns 400 for an unknown entity, op or malformed ids', async () => {
      for (const bad of [
        { ...createTrip(), entity: 'unknown_entity' },
        { ...createTrip(), op: 'upsert' },
        { ...createTrip(), entityId: 'not-a-uuid' },
        { ...createTrip(), mutationId: 'nope' },
        { ...createTrip(), baseVersion: -1 },
      ]) {
        const res = await push(app, alice.token, [bad]);
        expect(res.statusCode).toBe(400);
        expect(res.json().error.code).toBe('VALIDATION_FAILED');
      }
    });
  });
});

describe('GET /v1/sync/pull', () => {
  it('returns changes after the cursor ordered by server_seq with the right nextCursor', async () => {
    const tripId = uuidv7();
    await push(app, alice.token, [
      createTrip(tripId),
      createDestination(tripId),
      createDay(tripId, '2026-05-01'),
    ]);

    const all = (await pull(app, alice.token)).json();
    expect(all.changes.map((c: { entity: string }) => c.entity)).toEqual([
      'trips',
      'destinations',
      'trip_days',
    ]);
    expect(all.changes.map((c: { serverSeq: number }) => c.serverSeq)).toEqual([1, 2, 3]);
    expect(all).toMatchObject({ nextCursor: 3, hasMore: false });

    const after = (await pull(app, alice.token, '?cursor=1')).json();
    expect(after.changes).toHaveLength(2);
    expect(after.changes[0].row.id).not.toBe(tripId);
  });

  it('returns rows in the sync wire format without user_id', async () => {
    const tripId = uuidv7();
    await pushOne(alice, createTrip(tripId, { start_date: '2026-05-01', end_date: '2026-05-02' }));
    const { changes } = (await pull(app, alice.token)).json();
    expect(changes[0].row).toMatchObject({
      id: tripId,
      name: 'Budapest',
      start_date: '2026-05-01',
      end_date: '2026-05-02',
      primary_timezone: 'Europe/Budapest',
      cover_url: null,
      version: 1,
      server_seq: 1,
      deleted_at: null,
    });
    expect(changes[0].row).not.toHaveProperty('user_id');
  });

  it('returns the same cursor and no changes when nothing is new', async () => {
    await pushOne(alice, createTrip());
    const res = (await pull(app, alice.token, '?cursor=1')).json();
    expect(res).toEqual({ changes: [], nextCursor: 1, hasMore: false });
  });

  it('paginates with hasMore and loses or repeats nothing across pages', async () => {
    const tripIds = Array.from({ length: 5 }, () => uuidv7());
    await push(
      app,
      alice.token,
      tripIds.map((id) => createTrip(id)),
    );

    const seen: string[] = [];
    let cursor = 0;
    const flags: boolean[] = [];
    for (let guard = 0; guard < 10; guard += 1) {
      const page = (await pull(app, alice.token, `?cursor=${cursor}&limit=2`)).json();
      flags.push(page.hasMore);
      for (const change of page.changes) seen.push(change.row.id);
      cursor = page.nextCursor;
      if (!page.hasMore) break;
    }
    expect(flags).toEqual([true, true, false]);
    expect(seen).toEqual(tripIds);
  });

  it('paginates across tables by a single per-user sequence', async () => {
    const tripId = uuidv7();
    await push(app, alice.token, [
      createTrip(tripId),
      createDestination(tripId),
      createDay(tripId, '2026-05-01'),
      createDay(tripId, '2026-05-02'),
    ]);
    const first = (await pull(app, alice.token, '?limit=3')).json();
    expect(first.changes.map((c: { entity: string }) => c.entity)).toEqual([
      'trips',
      'destinations',
      'trip_days',
    ]);
    expect(first).toMatchObject({ hasMore: true, nextCursor: 3 });
    const second = (await pull(app, alice.token, `?cursor=${first.nextCursor}&limit=3`)).json();
    expect(second.changes).toHaveLength(1);
    expect(second.hasMore).toBe(false);
  });

  it('includes tombstones, and an updated row appears only at its latest seq', async () => {
    const tripId = uuidv7();
    const destinationId = uuidv7();
    await push(app, alice.token, [createTrip(tripId), createDestination(tripId, destinationId)]);
    await pushOne(
      alice,
      makeMutation({ entityId: tripId, op: 'delete', baseVersion: 1, patch: {} }),
    );

    const { changes } = (await pull(app, alice.token)).json();
    expect(changes).toHaveLength(2);
    for (const change of changes) {
      expect(change.row.deleted_at).not.toBeNull();
      expect(change.row.version).toBe(2);
    }
  });

  it('only returns the caller’s rows and uses an independent cursor per user', async () => {
    await pushOne(alice, createTrip(uuidv7(), { name: 'Alice trip' }));
    await pushOne(bob, createTrip(uuidv7(), { name: 'Bob trip' }));

    const aliceChanges = (await pull(app, alice.token)).json().changes;
    const bobChanges = (await pull(app, bob.token)).json().changes;
    expect(aliceChanges.map((c: { row: { name: string } }) => c.row.name)).toEqual(['Alice trip']);
    expect(bobChanges.map((c: { row: { name: string } }) => c.row.name)).toEqual(['Bob trip']);
    expect(bobChanges[0].serverSeq).toBe(1);
  });

  it('does not show another user’s rows even with a cursor of 0 after their deletes', async () => {
    const tripId = uuidv7();
    await pushOne(alice, createTrip(tripId));
    await pushOne(
      alice,
      makeMutation({ entityId: tripId, op: 'delete', baseVersion: 1, patch: {} }),
    );
    const res = (await pull(app, bob.token)).json();
    expect(res).toEqual({ changes: [], nextCursor: 0, hasMore: false });
  });

  it('returns 401 without a token', async () => {
    const res = await pull(app, undefined);
    expect(res.statusCode).toBe(401);
  });

  it('returns 400 VALIDATION_FAILED for bad query parameters', async () => {
    for (const query of ['?cursor=-1', '?limit=0', '?limit=501', '?cursor=abc']) {
      const res = await pull(app, alice.token, query);
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe('VALIDATION_FAILED');
    }
  });
});
