import type { SQLiteDatabase } from 'expo-sqlite';

import { initializeDatabase } from '@/features/data/schema';
import { createItem } from '@/features/itinerary/operations';
import { createStay } from '@/features/stays/operations';
import { clearOutbox } from '@/features/trips/outbox-repository';
import { createTrip } from '@/features/trips/trip-operations';
import { getDaysByTripId } from '@/features/trips/trip-repository';
import { createTestDb } from '@/test-utils/sqlite-test-db';

export interface World {
  db: SQLiteDatabase;
  tripId: string;
  dayIds: string[];
  /** Timed activity: 2026-05-02 10:00 Europe/Rome = 08:00Z. */
  itemId: string;
  /** Check-in 2026-05-01 15:00, check-out 2026-05-03 11:00 (Europe/Rome). */
  stayId: string;
}

export async function createWorld(): Promise<World> {
  const db = createTestDb();
  await initializeDatabase(db);
  const tripId = await createTrip(db, {
    name: 'Roma',
    startDate: '2026-05-01',
    endDate: '2026-05-03',
    primaryTimezone: 'Europe/Rome',
    destination: { name: 'Roma', countryCode: 'IT', timezone: 'Europe/Rome' },
  });
  const dayIds = (await getDaysByTripId(db, tripId)).map((day) => day.id);
  const itemId = await createItem(db, {
    tripId,
    dayId: dayIds[1] ?? null,
    kind: 'activity',
    title: 'Kolezyum',
    startLocal: '2026-05-02T10:00',
  });
  const stayId = await createStay(db, {
    tripId,
    name: 'Hotel Astoria',
    checkInDate: '2026-05-01',
    checkInTime: '15:00',
    checkOutDate: '2026-05-03',
    checkOutTime: '11:00',
  });
  await clearOutbox(db);
  await markAllSynced(db);
  return { db, tripId, dayIds, itemId, stayId };
}

export async function markAllSynced(db: SQLiteDatabase): Promise<void> {
  await clearOutbox(db);
  for (const table of [
    'trips',
    'destinations',
    'trip_days',
    'itinerary_items',
    'stays',
    'transport',
    'meal_details',
    'notes',
    'reminders',
    'expenses',
    'expense_budgets',
  ]) {
    await db.runAsync(`UPDATE ${table} SET version = 1`);
  }
}
