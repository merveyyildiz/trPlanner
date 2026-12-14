import { useDbQuery } from '@/features/data/use-db-query';

import {
  countDocumentsForTarget,
  getDocumentsForTarget,
  getDocumentsForTrip,
  getTripDocumentUsage,
  type TripDocumentUsage,
} from './repository';
import { documentTargetKey, type DocumentRow, type DocumentTarget } from './types';

// UI reads from SQLite only; writes go through ./operations.

interface QueryState {
  loading: boolean;
  error: Error | null;
  refresh: () => void;
}

const NO_USAGE: TripDocumentUsage = { count: 0, bytes: 0 };

/** The trip's visible documents, newest first. */
export function useDocuments(tripId: string): QueryState & { documents: DocumentRow[] } {
  const query = useDbQuery((db) => getDocumentsForTrip(db, tripId), [tripId]);
  return {
    documents: query.data ?? [],
    loading: query.loading,
    error: query.error,
    refresh: query.refresh,
  };
}

/** The visible documents linked to one item or stay. */
export function useDocumentsForTarget(
  target: DocumentTarget,
): QueryState & { documents: DocumentRow[] } {
  const query = useDbQuery((db) => getDocumentsForTarget(db, target), [documentTargetKey(target)]);
  return {
    documents: query.data ?? [],
    loading: query.loading,
    error: query.error,
    refresh: query.refresh,
  };
}

/** Count and bytes of the trip's visible documents (tab caption, 50 MB cap). */
export function useTripDocumentUsage(tripId: string): QueryState & { usage: TripDocumentUsage } {
  const query = useDbQuery((db) => getTripDocumentUsage(db, tripId), [tripId]);
  return {
    usage: query.data ?? NO_USAGE,
    loading: query.loading,
    error: query.error,
    refresh: query.refresh,
  };
}

/** How many documents a record has (delete dialogs). `null` target or still loading = 0. */
export function useDocumentCountFor(target: DocumentTarget | null): number {
  const query = useDbQuery(
    async (db) => (target === null ? 0 : countDocumentsForTarget(db, target)),
    [target === null ? 'none' : documentTargetKey(target)],
  );
  return query.data ?? 0;
}
