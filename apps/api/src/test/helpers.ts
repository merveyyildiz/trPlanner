import { sql } from 'drizzle-orm';
import { expect } from 'vitest';
import type { Mutation } from '@trplanner/shared';
import type { buildApp } from '../app.js';
import { getDb } from '../db/client.js';
import {
  destinations,
  expenseBudgets,
  expenses,
  itineraryItems,
  mealDetails,
  notes,
  passwordResets,
  processedMutations,
  reminders,
  refreshTokens,
  stays,
  transport,
  tripDays,
  trips,
  userSyncState,
  users,
} from '../db/schema.js';
import { uuidv7 } from '../lib/uuid.js';
import { assertTestDatabaseName } from './test-db.js';

export type App = Awaited<ReturnType<typeof buildApp>>;

export const PASSWORD = 'correct-horse-battery';

// Checks the live connection, not just the configured URL, before any destructive helper runs.
export async function assertConnectedToTestDb(): Promise<void> {
  const rows = await getDb().execute<{ name: string }>(sql`SELECT current_database() AS name`);
  const name = rows[0]?.name ?? '';
  assertTestDatabaseName(name);
}

// Children before parents: expenses/expense_budgets/reminders/notes/meal_details/transport/itinerary_items/stays/trip_days/destinations reference their parents with no ON DELETE CASCADE.
export async function cleanDb(): Promise<void> {
  const db = getDb();
  await assertConnectedToTestDb();
  await db.delete(processedMutations);
  await db.delete(expenses);
  await db.delete(expenseBudgets);
  await db.delete(reminders);
  await db.delete(notes);
  await db.delete(mealDetails);
  await db.delete(transport);
  await db.delete(stays);
  await db.delete(itineraryItems);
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

export function createItem(
  tripId: string,
  dayId: string | null,
  entityId = uuidv7(),
  patch: Record<string, unknown> = {},
): Mutation {
  return makeMutation({
    entity: 'itinerary_items',
    entityId,
    patch: {
      trip_id: tripId,
      day_id: dayId,
      kind: 'activity',
      title: 'Colosseum',
      sort_key: 'a0',
      ...patch,
    },
  });
}

// A transport detail row: its id (entityId) is the id of the transport item it belongs to.
export function createTransport(
  tripId: string,
  itemId: string,
  patch: Record<string, unknown> = {},
): Mutation {
  return makeMutation({
    entity: 'transport',
    entityId: itemId,
    patch: { trip_id: tripId, mode: 'flight', ...patch },
  });
}

export function createStay(
  tripId: string,
  entityId = uuidv7(),
  patch: Record<string, unknown> = {},
): Mutation {
  return makeMutation({
    entity: 'stays',
    entityId,
    patch: {
      trip_id: tripId,
      name: 'Hotel Astoria',
      timezone: 'Europe/Budapest',
      check_in_date: '2026-05-12',
      check_out_date: '2026-05-16',
      ...patch,
    },
  });
}

// A meal detail row: its id (entityId) is the id of the meal item it belongs to.
export function createMealDetails(
  tripId: string,
  itemId: string,
  patch: Record<string, unknown> = {},
): Mutation {
  return makeMutation({
    entity: 'meal_details',
    entityId: itemId,
    patch: { trip_id: tripId, ...patch },
  });
}

// A note; pass at most one of day_id / item_id / stay_id in the patch (none = trip-level note).
export function createNote(
  tripId: string,
  entityId = uuidv7(),
  patch: Record<string, unknown> = {},
): Mutation {
  return makeMutation({
    entity: 'notes',
    entityId,
    patch: { trip_id: tripId, body: 'Bring the printed voucher', ...patch },
  });
}

// A reminder; pass exactly one of item_id / stay_id and the matching anchor.
export function createReminder(
  tripId: string,
  entityId = uuidv7(),
  patch: Record<string, unknown> = {},
): Mutation {
  return makeMutation({
    entity: 'reminders',
    entityId,
    patch: { trip_id: tripId, anchor: 'start', offset_minutes: 180, ...patch },
  });
}

// An expense; defaults to a 12.50 EUR food spend. Pass item_id or stay_id (not both) to link it.
export function createExpense(
  tripId: string,
  entityId = uuidv7(),
  patch: Record<string, unknown> = {},
): Mutation {
  return makeMutation({
    entity: 'expenses',
    entityId,
    patch: { trip_id: tripId, category: 'food', amount_minor: 1250, currency: 'EUR', ...patch },
  });
}

// A category budget; the same (trip, category, currency) may be created twice on purpose.
export function createExpenseBudget(
  tripId: string,
  entityId = uuidv7(),
  patch: Record<string, unknown> = {},
): Mutation {
  return makeMutation({
    entity: 'expense_budgets',
    entityId,
    patch: { trip_id: tripId, category: 'food', currency: 'EUR', amount_minor: 30000, ...patch },
  });
}
