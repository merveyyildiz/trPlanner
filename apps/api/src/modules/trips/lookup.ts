import type { Db } from '../../db/types.js';
import type { TripDayRow, TripRow } from '../../db/schema.js';
import * as repo from './repository.js';

// Read-only entry points other modules (itinerary) use to check their parents, so they never
// query the trips tables themselves. Both include tombstones and are scoped by userId.

export function findTrip(db: Db, userId: string, tripId: string): Promise<TripRow | undefined> {
  return repo.findTripById(db, userId, tripId);
}

export function findDay(db: Db, userId: string, dayId: string): Promise<TripDayRow | undefined> {
  return repo.findDayById(db, userId, dayId);
}
