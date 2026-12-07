import { useDbQuery } from '@/features/data/use-db-query';

import { getStayById, getStaysByTripId } from './repository';
import type { Stay } from './types';

// UI reads from SQLite only; writes go through ./operations.

/** A trip's stays in check-in order. */
export function useStays(tripId: string): {
  stays: Stay[];
  loading: boolean;
  error: Error | null;
  refresh: () => void;
} {
  const query = useDbQuery((db) => getStaysByTripId(db, tripId), [tripId]);
  return {
    stays: query.data ?? [],
    loading: query.loading,
    error: query.error,
    refresh: query.refresh,
  };
}

/** One stay for its sheet/form; `stay` is null once it is deleted (here or on another device). */
export function useStay(stayId: string | null): {
  stay: Stay | null;
  loading: boolean;
  error: Error | null;
  refresh: () => void;
} {
  const query = useDbQuery(
    async (db) => (stayId === null ? null : getStayById(db, stayId)),
    [stayId],
  );
  return {
    stay: query.data ?? null,
    loading: query.loading,
    error: query.error,
    refresh: query.refresh,
  };
}
