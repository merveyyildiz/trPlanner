import { useDbQuery } from '@/features/data/use-db-query';

import { listCovers } from './cover-store';
import {
  getAllTrips,
  getDaysByTripId,
  getDestinationCounts,
  getDestinationNames,
  getDestinationsByTripId,
  getTripById,
} from './trip-repository';
import type { Destination, Trip, TripDay } from './trip-types';

export type TripListItem = Trip & {
  destinationCount: number;
  destinationNames: string[];
  /** Picture chosen on this phone (`file://`), or null. */
  localCoverUri: string | null;
};

export function useTrips(): {
  trips: TripListItem[];
  loading: boolean;
  error: Error | null;
  refresh: () => void;
} {
  const query = useDbQuery(async (db) => {
    const [trips, counts, names] = await Promise.all([
      getAllTrips(db),
      getDestinationCounts(db),
      getDestinationNames(db),
    ]);
    const covers = listCovers();
    return trips.map((trip) => ({
      ...trip,
      destinationCount: counts[trip.id] ?? 0,
      destinationNames: names[trip.id] ?? [],
      localCoverUri: covers[trip.id] ?? null,
    }));
  }, []);
  return {
    trips: query.data ?? [],
    loading: query.loading,
    error: query.error,
    refresh: query.refresh,
  };
}

type TripDetailData = { trip: Trip | null; destinations: Destination[]; days: TripDay[] };

export function useTripDetail(tripId: string): {
  trip: Trip | null;
  destinations: Destination[];
  days: TripDay[];
  loading: boolean;
  error: Error | null;
  refresh: () => void;
} {
  const query = useDbQuery<TripDetailData>(
    async (db) => {
      const [trip, destinations, days] = await Promise.all([
        getTripById(db, tripId),
        getDestinationsByTripId(db, tripId),
        getDaysByTripId(db, tripId),
      ]);
      return { trip, destinations, days };
    },
    [tripId],
  );
  return {
    trip: query.data?.trip ?? null,
    destinations: query.data?.destinations ?? [],
    days: query.data?.days ?? [],
    loading: query.loading,
    error: query.error,
    refresh: query.refresh,
  };
}
