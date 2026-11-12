import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import { uuidv7 } from '../../lib/uuid.js';
import {
  authHeaders,
  cleanDb,
  createDay,
  createDestination,
  createTrip,
  makeMutation,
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

function get(url: string, token?: string) {
  return app.inject({ method: 'GET', url, headers: token ? authHeaders(token) : {} });
}

describe('GET /v1/trips', () => {
  it('returns only the caller’s live trips as DTOs', async () => {
    const mine = uuidv7();
    const deleted = uuidv7();
    await push(app, alice.token, [
      createTrip(mine, { name: 'Lisbon', start_date: '2026-06-01', end_date: '2026-06-05' }),
      createTrip(deleted, { name: 'Gone' }),
    ]);
    await push(app, alice.token, [
      makeMutation({ entityId: deleted, op: 'delete', baseVersion: 1, patch: {} }),
    ]);
    await push(app, bob.token, [createTrip(uuidv7(), { name: 'Bob only' })]);

    const res = await get('/v1/trips', alice.token);
    expect(res.statusCode).toBe(200);
    const { trips } = res.json();
    expect(trips).toHaveLength(1);
    expect(trips[0]).toMatchObject({
      id: mine,
      name: 'Lisbon',
      startDate: '2026-06-01',
      endDate: '2026-06-05',
      primaryTimezone: 'Europe/Budapest',
      coverUrl: null,
      version: 1,
    });
    expect(trips[0]).not.toHaveProperty('userId');
    expect(trips[0]).not.toHaveProperty('user_id');
    expect(trips[0]).not.toHaveProperty('serverSeq');
    expect(trips[0]).not.toHaveProperty('deletedAt');
  });

  it('returns an empty list for a user with no trips', async () => {
    const res = await get('/v1/trips', alice.token);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ trips: [] });
  });

  it('orders by start date with undated trips last', async () => {
    await push(app, alice.token, [
      createTrip(uuidv7(), { name: 'Undated' }),
      createTrip(uuidv7(), { name: 'Later', start_date: '2026-09-01', end_date: '2026-09-02' }),
      createTrip(uuidv7(), { name: 'Sooner', start_date: '2026-07-01', end_date: '2026-07-02' }),
    ]);
    const { trips } = (await get('/v1/trips', alice.token)).json();
    expect(trips.map((t: { name: string }) => t.name)).toEqual(['Sooner', 'Later', 'Undated']);
  });

  it('returns 401 without a token', async () => {
    const res = await get('/v1/trips');
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe('UNAUTHORIZED');
  });
});

describe('GET /v1/trips/:id', () => {
  it('returns the trip with its destinations and days in order', async () => {
    const tripId = uuidv7();
    const destinationId = uuidv7();
    await push(app, alice.token, [
      createTrip(tripId, { start_date: '2026-05-01', end_date: '2026-05-02' }),
      createDestination(tripId, uuidv7(), { name: 'Second', sort_key: 'a1' }),
      createDestination(tripId, destinationId, { name: 'First', sort_key: 'a0' }),
      createDay(tripId, '2026-05-02'),
      createDay(tripId, '2026-05-01', uuidv7(), { title: 'Arrival' }),
    ]);

    const res = await get(`/v1/trips/${tripId}`, alice.token);
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.trip).toMatchObject({ id: tripId, name: 'Budapest' });
    expect(body.destinations.map((d: { name: string }) => d.name)).toEqual(['First', 'Second']);
    expect(body.destinations[0]).toMatchObject({
      id: destinationId,
      tripId,
      countryCode: 'HU',
      timezone: 'Europe/Budapest',
      lat: null,
      sortKey: 'a0',
    });
    expect(body.days.map((d: { date: string }) => d.date)).toEqual(['2026-05-01', '2026-05-02']);
    expect(body.days[0]).toMatchObject({ title: 'Arrival', timezone: 'Europe/Budapest' });
  });

  it('omits soft-deleted destinations and days', async () => {
    const tripId = uuidv7();
    const destinationId = uuidv7();
    await push(app, alice.token, [createTrip(tripId), createDestination(tripId, destinationId)]);
    await push(app, alice.token, [
      makeMutation({
        entity: 'destinations',
        entityId: destinationId,
        op: 'delete',
        baseVersion: 1,
        patch: {},
      }),
    ]);
    const body = (await get(`/v1/trips/${tripId}`, alice.token)).json();
    expect(body.destinations).toEqual([]);
  });

  it('returns 404 TRIP_NOT_FOUND (not 403) for another user’s trip', async () => {
    const tripId = uuidv7();
    await push(app, alice.token, [createTrip(tripId)]);
    const res = await get(`/v1/trips/${tripId}`, bob.token);
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe('TRIP_NOT_FOUND');
  });

  it('returns the same 404 for an unknown id as for another user’s id', async () => {
    const tripId = uuidv7();
    await push(app, alice.token, [createTrip(tripId)]);
    const other = await get(`/v1/trips/${tripId}`, bob.token);
    const unknown = await get(`/v1/trips/${uuidv7()}`, bob.token);
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json().error.code).toBe(other.json().error.code);
    expect(unknown.json().error.message).toBe(other.json().error.message);
  });

  it('returns 404 for a soft-deleted trip', async () => {
    const tripId = uuidv7();
    await push(app, alice.token, [createTrip(tripId)]);
    await push(app, alice.token, [
      makeMutation({ entityId: tripId, op: 'delete', baseVersion: 1, patch: {} }),
    ]);
    const res = await get(`/v1/trips/${tripId}`, alice.token);
    expect(res.statusCode).toBe(404);
  });

  it('returns 400 VALIDATION_FAILED for a malformed id', async () => {
    const res = await get('/v1/trips/not-a-uuid', alice.token);
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION_FAILED');
  });

  it('returns 401 without a token', async () => {
    const res = await get(`/v1/trips/${uuidv7()}`);
    expect(res.statusCode).toBe(401);
  });
});
