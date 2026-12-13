import { useDbQuery } from '@/features/data/use-db-query';
import { getItemsByTripId } from '@/features/itinerary/repository';
import type { ItineraryItem } from '@/features/itinerary/types';
import { usePinnedNotes } from '@/features/notes/use-notes';
import { useStays } from '@/features/stays/use-stays';
import { getActiveTransportByTripId } from '@/features/transport/repository';
import type { TransportDetail } from '@/features/transport/types';

// Section data of the overview, read live from SQLite. Each source reports its own error so one
// failing read costs one section, not the whole page (UX spec States table).

type Source<T> = {
  data: T;
  loading: boolean;
  error: Error | null;
  refresh: () => void;
};

export function useTripItems(tripId: string): Source<ItineraryItem[]> {
  const query = useDbQuery((db) => getItemsByTripId(db, tripId), [tripId]);
  return {
    data: query.data ?? [],
    loading: query.loading,
    error: query.error,
    refresh: query.refresh,
  };
}

export function useTripTransports(tripId: string): Source<Record<string, TransportDetail>> {
  const query = useDbQuery(
    async (db) => {
      const details = await getActiveTransportByTripId(db, tripId);
      return Object.fromEntries(details.map((detail) => [detail.id, detail]));
    },
    [tripId],
  );
  return {
    data: query.data ?? {},
    loading: query.loading,
    error: query.error,
    refresh: query.refresh,
  };
}

export function useOverviewData(tripId: string) {
  const items = useTripItems(tripId);
  const transports = useTripTransports(tripId);
  const stays = useStays(tripId);
  const pinned = usePinnedNotes(tripId);
  return {
    items,
    transports,
    stays: {
      data: stays.stays,
      loading: stays.loading,
      error: stays.error,
      refresh: stays.refresh,
    },
    pinned: {
      data: pinned.pinned,
      loading: pinned.loading,
      error: pinned.error,
      refresh: pinned.refresh,
    },
    loading: items.loading || transports.loading || stays.loading || pinned.loading,
  };
}
