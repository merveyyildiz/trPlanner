import { expect } from 'vitest';
import type { Mutation } from '@trplanner/shared';
import type { buildApp } from '../app.js';
import { getDb } from '../db/client.js';
import {
  destinations,
  passwordResets,
  processedMutations,
  refreshTokens,
  tripDays,
  trips,
  userSyncState,
  users,
} from '../db/schema.js';
import { uuidv7 } from '../lib/uuid.js';

export type App = Awaited<ReturnType<typeof buildApp>>;

export const PASSWORD = 'correct-horse-battery';

// Children before parents: trip_days/destinations reference trips with no ON DELETE CASCADE.
export async function cleanDb(): Promise<void> {
  const db = getDb();
  await db.delete(processedMutations);
  await db.delete(tripDays);
  await db.delete(destinations);
  await db.delete(trips);
  await db.delete(passwordResets);
  await db.delete(refreshTokens);
  await db.delete(userSyncState);
  await db.delete(users);
}

export interface TestUser {
  userId: string;
  token: string;
}

export async function registerUser(app: App, email: string): Promise<TestUser> {
  const res = await app.inject({
    method: 'POST',
    url: '/v1/auth/register',
    payload: { email, password: PASSWORD, displayName: 'Tester' },
  });
  expect(res.statusCode).toBe(201);
  const body = res.json();
  return { userId: body.user.id, token: body.accessToken };
}

export function authHeaders(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

export function push(app: App, token: string | undefined, mutations: unknown[]) {
  return app.inject({
    method: 'POST',
    url: '/v1/sync/push',
    payload: { mutations },
    headers: token ? authHeaders(token) : {},
  });
}

export function pull(app: App, token: string | undefined, query = '') {
  return app.inject({
    method: 'GET',
    url: `/v1/sync/pull${query}`,
    headers: token ? authHeaders(token) : {},
  });
}

export function makeMutation(overrides: Partial<Mutation> = {}): Mutation {
  return {
    mutationId: uuidv7(),
    entity: 'trips',
    entityId: uuidv7(),
    op: 'create',
    patch: { name: 'Budapest', primary_timezone: 'Europe/Budapest' },
    baseVersion: 0,
    baseSnapshot: {},
    ...overrides,
  };
}

export function createTrip(entityId = uuidv7(), patch: Record<string, unknown> = {}): Mutation {
  return makeMutation({
    entityId,
    patch: { name: 'Budapest', primary_timezone: 'Europe/Budapest', ...patch },
  });
}

export function createDestination(
  tripId: string,
  entityId = uuidv7(),
  patch: Record<string, unknown> = {},
): Mutation {
  return makeMutation({
    entity: 'destinations',
    entityId,
    patch: {
      trip_id: tripId,
      name: 'Budapest',
      timezone: 'Europe/Budapest',
      country_code: 'HU',
      sort_key: 'a0',
      ...patch,
    },
  });
}

export function createDay(
  tripId: string,
  date: string,
  entityId = uuidv7(),
  patch: Record<string, unknown> = {},
): Mutation {
  return makeMutation({
    entity: 'trip_days',
    entityId,
    patch: { trip_id: tripId, date, timezone: 'Europe/Budapest', ...patch },
  });
}
