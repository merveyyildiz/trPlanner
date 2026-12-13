import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import { getDb } from '../../db/client.js';
import { notes, userSyncState } from '../../db/schema.js';
import { uuidv7 } from '../../lib/uuid.js';
import {
  cleanDb,
  createDay,
  createDestination,
  createItem,
  createNote,
  createStay,
  createTrip,
  makeMutation,
  pull,
  push,
  registerUser,
  type App,
  type TestUser,
} from '../../test/helpers.js';

// Notes sync through POST /v1/sync/push and GET /v1/sync/pull as the entity `notes` (ADR 0017);
// there are no REST routes, so these are the endpoint tests.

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

async function getNote(id: string) {
  const [row] = await getDb().select().from(notes).where(eq(notes.id, id));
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
    createStay(tripId, stayId),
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
) => makeMutation({ entity: entity as 'notes', entityId, op: kind, baseVersion, patch });

describe('notes push: create at every level', () => {
  it('creates a trip-level note with defaults, version 1 and the next server_seq', async () => {
    const { tripId } = await setupTrip(alice);
    const noteId = uuidv7();
    const result = await pushOne(alice, createNote(tripId, noteId));
    expect(result).toEqual({ status: 'applied', version: 1, serverSeq: 6 });
    expect(await getNote(noteId)).toMatchObject({
      userId: alice.userId,
      tripId,
      dayId: null,
      itemId: null,
      stayId: null,
      body: 'Bring the printed voucher',
      pinned: false,
      deletedAt: null,
      version: 1,
    });
  });

  it('creates notes on a day, an item (including a transport item) and a stay', async () => {
    const { tripId, dayId, itemId, stayId } = await setupTrip(alice);
    const ids = { day: uuidv7(), item: uuidv7(), stay: uuidv7() };
    expect(
      await pushOne(alice, createNote(tripId, ids.day, { day_id: dayId, pinned: true })),
    ).toMatchObject({ status: 'applied' });
    expect(await pushOne(alice, createNote(tripId, ids.item, { item_id: itemId }))).toMatchObject({
      status: 'applied',
    });
    expect(await pushOne(alice, createNote(tripId, ids.stay, { stay_id: stayId }))).toMatchObject({
      status: 'applied',
    });
    expect(await getNote(ids.day)).toMatchObject({
      dayId,
      itemId: null,
      stayId: null,
      pinned: true,
    });
    expect(await getNote(ids.item)).toMatchObject({ dayId: null, itemId, stayId: null });
    expect(await getNote(ids.stay)).toMatchObject({ dayId: null, itemId: null, stayId });
  });

  it('accepts a note created in the same batch as its target', async () => {
    const tripId = uuidv7();
    const itemId = uuidv7();
    const noteId = uuidv7();
    const res = await push(app, alice.token, [
      createTrip(tripId),
      createItem(tripId, null, itemId),
      createNote(tripId, noteId, { item_id: itemId }),
    ]);
    expect(res.json().results.map((r: { status: string }) => r.status)).toEqual([
      'applied',
      'applied',
      'applied',
    ]);
    expect(await getNote(noteId)).toMatchObject({ itemId });
  });

  it('keeps line breaks, emoji and links exactly as typed', async () => {
    const { tripId } = await setupTrip(alice);
    const noteId = uuidv7();
    const body = 'Line 1\n\nCall +90 212 123 45 67 \u{1F4DE}\nhttps://example.com/x?y=1  ';
    await pushOne(alice, createNote(tripId, noteId, { body }));
    expect((await getNote(noteId))?.body).toBe(body);
  });

  it('returns the note on pull in snake_case without user_id', async () => {
    const { tripId, stayId } = await setupTrip(alice);
    const noteId = uuidv7();
    await pushOne(alice, createNote(tripId, noteId, { stay_id: stayId, pinned: true }));
    const { changes } = (await pull(app, alice.token, '?cursor=5')).json();
    expect(changes).toHaveLength(1);
    expect(changes[0].entity).toBe('notes');
    expect(changes[0].row).toEqual({
      id: noteId,
      trip_id: tripId,
      day_id: null,
      item_id: null,
      stay_id: stayId,
      body: 'Bring the printed voucher',
      pinned: true,
      version: 1,
      server_seq: 6,
      created_at: expect.any(String),
      updated_at: expect.any(String),
      deleted_at: null,
    });
  });
});

describe('notes push: validation and rules', () => {
  it.each([
    ['empty body', { body: '' }],
    ['body over 10000 characters', { body: 'a'.repeat(10_001) }],
    ['non-boolean pinned', { pinned: 'yes' }],
    ['unknown field', { color: 'red' }],
    ['malformed target id', { item_id: 'not-a-uuid' }],
  ])('rejects %s', async (_name, patch) => {
    const { tripId } = await setupTrip(alice);
    const noteId = uuidv7();
    expect(await pushOne(alice, createNote(tripId, noteId, patch))).toMatchObject({
      status: 'rejected',
      code: 'SYNC_MUTATION_INVALID',
    });
    expect(await getNote(noteId)).toBeUndefined();
  });

  it('accepts a body of exactly 10000 characters', async () => {
    const { tripId } = await setupTrip(alice);
    expect(
      await pushOne(alice, createNote(tripId, uuidv7(), { body: 'a'.repeat(10_000) })),
    ).toMatchObject({ status: 'applied' });
  });

  it('rejects more than one target in the schema, and the database CHECKs hold as a backstop', async () => {
    const { tripId, dayId, itemId } = await setupTrip(alice);
    const noteId = uuidv7();
    expect(
      await pushOne(alice, createNote(tripId, noteId, { day_id: dayId, item_id: itemId })),
    ).toMatchObject({ status: 'rejected', code: 'SYNC_MUTATION_INVALID' });
    expect(await getNote(noteId)).toBeUndefined();

    const base = { userId: alice.userId, tripId, serverSeq: 99 };
    await expect(
      getDb()
        .insert(notes)
        .values({ ...base, id: uuidv7(), dayId, itemId, body: 'x' }),
    ).rejects.toThrow();
    await expect(
      getDb()
        .insert(notes)
        .values({ ...base, id: uuidv7(), body: '' }),
    ).rejects.toThrow();
  });

  it('rejects an update that tries to change a target, or changes nothing', async () => {
    const { tripId, dayId } = await setupTrip(alice);
    const noteId = uuidv7();
    await pushOne(alice, createNote(tripId, noteId));
    for (const patch of [{ day_id: dayId }, { trip_id: uuidv7() }, {}, { body: '' }]) {
      expect(await pushOne(alice, op('notes', noteId, 'update', 1, patch))).toMatchObject({
        status: 'rejected',
        code: 'SYNC_MUTATION_INVALID',
      });
    }
    expect(await getNote(noteId)).toMatchObject({ dayId: null, version: 1 });
  });

  it('returns 401 without a token', async () => {
    const { tripId } = await setupTrip(alice);
    expect((await push(app, undefined, [createNote(tripId)])).statusCode).toBe(401);
  });

  it('rejects a note on a deleted trip', async () => {
    const { tripId } = await setupTrip(alice);
    await pushOne(alice, op('trips', tripId, 'delete', 1));
    expect(await pushOne(alice, createNote(tripId))).toMatchObject({
      status: 'rejected',
      code: 'SYNC_ENTITY_NOT_FOUND',
    });
  });
});

describe('notes push: update, replay, conflict, delete', () => {
  it('updates body and pinned independently and bumps the version', async () => {
    const { tripId } = await setupTrip(alice);
    const noteId = uuidv7();
    await pushOne(alice, createNote(tripId, noteId));
    expect(await pushOne(alice, op('notes', noteId, 'update', 1, { pinned: true }))).toMatchObject({
      status: 'applied',
      version: 2,
    });
    expect(
      await pushOne(alice, op('notes', noteId, 'update', 2, { body: 'Edited' })),
    ).toMatchObject({ status: 'applied', version: 3 });
    expect(await getNote(noteId)).toMatchObject({ body: 'Edited', pinned: true, version: 3 });
  });

  it('replaying the same mutation id returns the stored result without a second apply', async () => {
    const { tripId } = await setupTrip(alice);
    const mutation = createNote(tripId);
    const first = await pushOne(alice, mutation);
    const seqAfterFirst = await lastSeq(alice.userId);
    expect(await pushOne(alice, mutation)).toEqual(first);
    expect(await lastSeq(alice.userId)).toBe(seqAfterFirst);
  });

  it('treats a create for an existing id (lost ledger entry) as an applied replay', async () => {
    const { tripId } = await setupTrip(alice);
    const noteId = uuidv7();
    await pushOne(alice, createNote(tripId, noteId, { body: 'first' }));
    expect(await pushOne(alice, createNote(tripId, noteId, { body: 'second' }))).toMatchObject({
      status: 'applied',
      version: 1,
    });
    expect((await getNote(noteId))?.body).toBe('first');
  });

  it('returns a conflict with the current row for a stale base version (3-way merge input)', async () => {
    const { tripId } = await setupTrip(alice);
    const noteId = uuidv7();
    await pushOne(alice, createNote(tripId, noteId, { body: 'base' }));
    await pushOne(alice, op('notes', noteId, 'update', 1, { body: 'theirs' }));
    const result = await pushOne(alice, op('notes', noteId, 'update', 1, { pinned: true }));
    expect(result).toMatchObject({
      status: 'conflict',
      current: { id: noteId, body: 'theirs', pinned: false, version: 2 },
    });
    // Nothing from the stale edit was applied; the client rebases the untouched `pinned` field.
    expect(await getNote(noteId)).toMatchObject({ body: 'theirs', pinned: false, version: 2 });
    expect(await pushOne(alice, op('notes', noteId, 'update', 2, { pinned: true }))).toMatchObject({
      status: 'applied',
      version: 3,
    });
  });

  it('soft-deletes, treats a repeated delete as applied and conflicts on editing the tombstone', async () => {
    const { tripId } = await setupTrip(alice);
    const noteId = uuidv7();
    await pushOne(alice, createNote(tripId, noteId));
    expect(await pushOne(alice, op('notes', noteId, 'delete', 1))).toMatchObject({
      status: 'applied',
      version: 2,
    });
    expect((await getNote(noteId))?.deletedAt).toBeInstanceOf(Date);
    expect(await pushOne(alice, op('notes', noteId, 'delete', 1))).toMatchObject({
      status: 'applied',
      version: 2,
    });
    expect(await pushOne(alice, op('notes', noteId, 'update', 2, { body: 'late' }))).toMatchObject({
      status: 'conflict',
      current: { id: noteId, deleted_at: expect.any(String) },
    });
  });
});

describe('notes ownership', () => {
  it('rejects another user creating a note on my trip or any of my targets', async () => {
    const { tripId, dayId, itemId, stayId } = await setupTrip(alice);
    const bobTrip = uuidv7();
    await pushOne(bob, createTrip(bobTrip));
    const targets: Array<Record<string, unknown>> = [
      {},
      { day_id: dayId },
      { item_id: itemId },
      { stay_id: stayId },
    ];
    for (const target of targets) {
      // Naming my trip, and naming theirs with my target id: both are "not found".
      // A trip-level note on his own trip is legitimate, so only my trip applies to the empty target.
      const trips = Object.keys(target).length === 0 ? [tripId] : [tripId, bobTrip];
      for (const trip of trips) {
        const noteId = uuidv7();
        expect(await pushOne(bob, createNote(trip, noteId, target))).toMatchObject({
          status: 'rejected',
          code: 'SYNC_ENTITY_NOT_FOUND',
        });
        expect(await getNote(noteId)).toBeUndefined();
      }
    }
  });

  it('never updates, deletes or reveals another user’s note', async () => {
    const { tripId } = await setupTrip(alice);
    const noteId = uuidv7();
    await pushOne(alice, createNote(tripId, noteId, { body: 'private' }));
    const unknown = uuidv7();
    for (const kind of ['update', 'delete'] as const) {
      const mk = (id: string) =>
        op('notes', id, kind, 1, kind === 'update' ? { body: 'hacked' } : {});
      const foreign = await pushOne(bob, mk(noteId));
      expect(foreign).toMatchObject({ status: 'rejected', code: 'SYNC_ENTITY_NOT_FOUND' });
      expect(foreign).toEqual(await pushOne(bob, mk(unknown)));
    }
    expect(await getNote(noteId)).toMatchObject({ body: 'private', version: 1, deletedAt: null });
    expect((await pull(app, bob.token)).json()).toEqual({
      changes: [],
      nextCursor: 0,
      hasMore: false,
    });
  });

  it('rejects a target that belongs to another of my trips', async () => {
    const { dayId, itemId, stayId } = await setupTrip(alice);
    const otherTrip = uuidv7();
    await pushOne(alice, createTrip(otherTrip));
    for (const target of [{ day_id: dayId }, { item_id: itemId }, { stay_id: stayId }]) {
      const noteId = uuidv7();
      expect(await pushOne(alice, createNote(otherTrip, noteId, target))).toMatchObject({
        status: 'rejected',
        code: 'SYNC_ENTITY_NOT_FOUND',
      });
      expect(await getNote(noteId)).toBeUndefined();
    }
  });

  it('rejects a target id that does not exist at all', async () => {
    const { tripId } = await setupTrip(alice);
    for (const target of [{ day_id: uuidv7() }, { item_id: uuidv7() }, { stay_id: uuidv7() }]) {
      expect(await pushOne(alice, createNote(tripId, uuidv7(), target))).toMatchObject({
        status: 'rejected',
        code: 'SYNC_ENTITY_NOT_FOUND',
      });
    }
  });
});

describe('notes with removed targets', () => {
  it('stores a note on an already-deleted item or stay as a live trip-level note', async () => {
    const { tripId, itemId, stayId } = await setupTrip(alice);
    await pushOne(alice, op('itinerary_items', itemId, 'delete', 1));
    await pushOne(alice, op('stays', stayId, 'delete', 1));
    const onItem = uuidv7();
    const onStay = uuidv7();
    expect(await pushOne(alice, createNote(tripId, onItem, { item_id: itemId }))).toMatchObject({
      status: 'applied',
    });
    expect(await pushOne(alice, createNote(tripId, onStay, { stay_id: stayId }))).toMatchObject({
      status: 'applied',
    });
    // ADR 0017 amendment: the text is kept, attached to the trip, never stored only as a tombstone.
    expect(await getNote(onItem)).toMatchObject({ itemId: null, stayId: null, deletedAt: null });
    expect(await getNote(onStay)).toMatchObject({ itemId: null, stayId: null, deletedAt: null });
  });

  it('stores a note on an already-removed day as a live trip-level note', async () => {
    const { tripId, dayId } = await setupTrip(alice);
    await pushOne(alice, op('trip_days', dayId, 'delete', 1));
    const noteId = uuidv7();
    expect(await pushOne(alice, createNote(tripId, noteId, { day_id: dayId }))).toMatchObject({
      status: 'applied',
    });
    expect(await getNote(noteId)).toMatchObject({ dayId: null, deletedAt: null });
  });
});

describe('notes cascades', () => {
  it('deleting an item tombstones its notes, each with its own version and a later server_seq', async () => {
    const { tripId, dayId, itemId } = await setupTrip(alice);
    const onItem = uuidv7();
    const onDay = uuidv7();
    await pushOne(alice, createNote(tripId, onItem, { item_id: itemId }));
    await pushOne(alice, createNote(tripId, onDay, { day_id: dayId }));
    const result = await pushOne(alice, op('itinerary_items', itemId, 'delete', 1));
    expect(result).toMatchObject({ status: 'applied', serverSeq: 8 });
    expect(await getNote(onItem)).toMatchObject({ version: 2, serverSeq: 9 });
    expect((await getNote(onItem))?.deletedAt).toBeInstanceOf(Date);
    // A note on the item's day is not touched.
    expect(await getNote(onDay)).toMatchObject({ version: 1, deletedAt: null });

    const { changes } = (await pull(app, alice.token, '?cursor=7')).json();
    expect(changes.map((c: { entity: string }) => c.entity)).toEqual(['itinerary_items', 'notes']);
    expect(changes[1].row.deleted_at).toEqual(expect.any(String));
  });

  it('deleting a stay tombstones its notes and leaves other notes alone', async () => {
    const { tripId, stayId } = await setupTrip(alice);
    const onStay = uuidv7();
    const onTrip = uuidv7();
    await pushOne(alice, createNote(tripId, onStay, { stay_id: stayId }));
    await pushOne(alice, createNote(tripId, onTrip));
    await pushOne(alice, op('stays', stayId, 'delete', 1));
    expect(await getNote(onStay)).toMatchObject({ version: 2 });
    expect((await getNote(onStay))?.deletedAt).toBeInstanceOf(Date);
    expect(await getNote(onTrip)).toMatchObject({ version: 1, deletedAt: null });
  });

  it('deleting the trip tombstones notes at every level', async () => {
    const { tripId, dayId, itemId, stayId } = await setupTrip(alice);
    const ids = [uuidv7(), uuidv7(), uuidv7(), uuidv7()];
    await pushOne(alice, createNote(tripId, ids[0]));
    await pushOne(alice, createNote(tripId, ids[1], { day_id: dayId }));
    await pushOne(alice, createNote(tripId, ids[2], { item_id: itemId }));
    await pushOne(alice, createNote(tripId, ids[3], { stay_id: stayId }));
    const before = await lastSeq(alice.userId);
    expect(await pushOne(alice, op('trips', tripId, 'delete', 1))).toMatchObject({
      status: 'applied',
    });
    for (const id of ids) {
      const row = await getNote(id);
      expect(row?.deletedAt).toBeInstanceOf(Date);
      expect(row?.serverSeq).toBeGreaterThan(before);
    }
    // A device pulling from before the delete receives every note tombstone.
    const { changes } = (await pull(app, alice.token, `?cursor=${before}`)).json();
    const noteTombstones = changes.filter(
      (c: { entity: string; row: { deleted_at: string | null } }) =>
        c.entity === 'notes' && c.row.deleted_at !== null,
    );
    expect(noteTombstones).toHaveLength(4);
  });

  it('removing a day re-targets its notes to the trip with a version bump and keeps the text', async () => {
    const { tripId, dayId, itemId } = await setupTrip(alice);
    const onDay = uuidv7();
    const onItem = uuidv7();
    await pushOne(alice, createNote(tripId, onDay, { day_id: dayId, body: 'Museum is closed' }));
    await pushOne(alice, createNote(tripId, onItem, { item_id: itemId }));
    const before = await lastSeq(alice.userId);
    expect(await pushOne(alice, op('trip_days', dayId, 'delete', 1))).toMatchObject({
      status: 'applied',
    });
    const moved = await getNote(onDay);
    expect(moved).toMatchObject({
      dayId: null,
      itemId: null,
      stayId: null,
      body: 'Museum is closed',
      deletedAt: null,
      version: 2,
    });
    expect(moved?.serverSeq).toBeGreaterThan(before);
    // The item (moved to ideas) keeps its note.
    expect(await getNote(onItem)).toMatchObject({ itemId, version: 1, deletedAt: null });

    const { changes } = (await pull(app, alice.token, `?cursor=${before}`)).json();
    const change = changes.find((c: { row: { id: string } }) => c.row.id === onDay);
    expect(change.row).toMatchObject({ day_id: null, version: 2, deleted_at: null });
  });
});

describe('notes in pull', () => {
  it('lists notes after their parents in server_seq order and pages with the cursor', async () => {
    const { tripId, itemId } = await setupTrip(alice);
    const noteId = uuidv7();
    await pushOne(alice, createNote(tripId, noteId, { item_id: itemId }));
    const { changes } = (await pull(app, alice.token)).json();
    expect(changes.map((c: { entity: string }) => c.entity)).toEqual([
      'trips',
      'destinations',
      'trip_days',
      'itinerary_items',
      'stays',
      'notes',
    ]);

    // seqs: trip 1, destination 2, day 3, item 4, stay 5, note 6.
    const first = (await pull(app, alice.token, '?limit=5')).json();
    expect(first.hasMore).toBe(true);
    expect(first.changes.some((c: { entity: string }) => c.entity === 'notes')).toBe(false);
    const second = (await pull(app, alice.token, `?cursor=${first.nextCursor}&limit=5`)).json();
    expect(second.hasMore).toBe(false);
    expect(second.changes).toHaveLength(1);
    expect(second.changes[0]).toMatchObject({ entity: 'notes', serverSeq: 6, row: { id: noteId } });
  });
});
