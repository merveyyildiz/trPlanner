import { useDbQuery } from '@/features/data/use-db-query';

import { loadDayTimeline, type DayTimeline } from './day-timeline';

/** Stored items + derived rows + stay bands for one day, live from SQLite. */
export function useDayTimeline(dayId: string): DayTimeline & {
  loading: boolean;
  error: Error | null;
  refresh: () => void;
} {
  const query = useDbQuery((db) => loadDayTimeline(db, dayId), [dayId]);
  return {
    day: query.data?.day ?? null,
    rows: query.data?.rows ?? [],
    bands: query.data?.bands ?? [],
    transportByItemId: query.data?.transportByItemId ?? {},
    arrivalSources: query.data?.arrivalSources ?? {},
    loading: query.loading,
    error: query.error,
    refresh: query.refresh,
  };
}
