import type {
  DestinationDto,
  TripDayDto,
  TripDetailResponse,
  TripDto,
  TripListResponse,
} from '@trplanner/shared';
import { getDb } from '../../db/client.js';
import type { DestinationRow, TripDayRow, TripRow } from '../../db/schema.js';
import { TripNotFoundError } from './errors.js';
import * as repo from './repository.js';

// Sync entry points live in apply.ts; the sync module imports them from here.
export { applyMutation, listChangesSince } from './apply.js';
export type { AllocateSeq, ApplyContext } from './apply.js';

// DTOs are explicit so user_id, server_seq and deleted_at never leave the API.
function toTripDto(row: TripRow): TripDto {
  return {
    id: row.id,
    name: row.name,
    startDate: row.startDate,
    endDate: row.endDate,
    primaryTimezone: row.primaryTimezone,
    coverUrl: row.coverUrl,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toDestinationDto(row: DestinationRow): DestinationDto {
  return {
    id: row.id,
    tripId: row.tripId,
    name: row.name,
    countryCode: row.countryCode,
    timezone: row.timezone,
    lat: row.lat,
    lng: row.lng,
    sortKey: row.sortKey,
    version: row.version,
  };
}

function toTripDayDto(row: TripDayRow): TripDayDto {
  return {
    id: row.id,
    tripId: row.tripId,
    date: row.date,
    timezone: row.timezone,
    title: row.title,
    destinationId: row.destinationId,
    version: row.version,
  };
}

export async function listTrips(userId: string): Promise<TripListResponse> {
  const rows = await repo.findTripsByUser(getDb(), userId);
  return { trips: rows.map(toTripDto) };
}

export async function getTripDetail(userId: string, tripId: string): Promise<TripDetailResponse> {
  const db = getDb();
  const trip = await repo.findTripById(db, userId, tripId);
  // Missing, soft-deleted and someone else's trips are indistinguishable on purpose.
  if (!trip || trip.deletedAt !== null) throw new TripNotFoundError();
  const [destinations, days] = await Promise.all([
    repo.findDestinationsByTrip(db, userId, tripId),
    repo.findDaysByTrip(db, userId, tripId),
  ]);
  return {
    trip: toTripDto(trip),
    destinations: destinations.map(toDestinationDto),
    days: days.map(toTripDayDto),
  };
}
