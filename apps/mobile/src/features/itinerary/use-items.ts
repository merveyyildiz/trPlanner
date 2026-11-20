import { useDbQuery } from '@/features/data/use-db-query';

import { getIdeasByTripId, getItemById, getItemCounts, getItemsByDayId } from './repository';
import type { ItineraryItem } from './types';

// UI reads trip data from SQLite only; writes go through ./operations. Every hook re-runs when a
// local write or a sync changes the data (see useDbQuery).

type ListState = {
  items: ItineraryItem[];
  loading: boolean;
  error: Error | null;
  refresh: () => void;
};

/** A day's items strictly in sort_key order (the user's order). */
export function useDayItems(dayId: string): ListState {
  const query = useDbQuery((db) => getItemsByDayId(db, dayId), [dayId]);
  return {
    items: query.data ?? [],
    loading: query.loading,
    error: query.error,
    refresh: query.refresh,
  };
}

/** Fikirler: the trip's unscheduled items in sort_key order. */
export function useIdeas(tripId: string): ListState {
  const query = useDbQuery((db) => getIdeasByTripId(db, tripId), [tripId]);
  return {
    items: query.data ?? [],
    loading: query.loading,
    error: query.error,
    refresh: query.refresh,
  };
}

/** One item for the detail sheet; `item` is null once it is deleted (here or on another device). */
export function useItem(itemId: string | null): {
  item: ItineraryItem | null;
  loading: boolean;
  error: Error | null;
  refresh: () => void;
} {
  const query = useDbQuery(
    async (db) => (itemId === null ? null : getItemById(db, itemId)),
    [itemId],
  );
  return {
    item: query.data ?? null,
    loading: query.loading,
    error: query.error,
    refresh: query.refresh,
  };
}

/** Item counts per day id and for ideas, for the day picker and day strip. */
export function useItemCounts(tripId: string): {
  byDay: Record<string, number>;
  ideas: number;
  loading: boolean;
  error: Error | null;
  refresh: () => void;
} {
  const query = useDbQuery((db) => getItemCounts(db, tripId), [tripId]);
  return {
    byDay: query.data?.byDay ?? {},
    ideas: query.data?.ideas ?? 0,
    loading: query.loading,
    error: query.error,
    refresh: query.refresh,
  };
}
