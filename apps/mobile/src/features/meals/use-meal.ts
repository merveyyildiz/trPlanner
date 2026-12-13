import { useDbQuery } from '@/features/data/use-db-query';

import { getActiveMealDetail, getActiveMealDetailsByTripId } from './repository';
import type { MealDetail } from './types';

/**
 * The detail of a meal item. `meal` is null when the item has none (created before 7b, a kind
 * switched to meal and not yet detailed, or the brief window before it syncs in) and when the item
 * is deleted or no longer a meal: readers then show a generic item.
 */
export function useMealDetail(itemId: string | null): {
  meal: MealDetail | null;
  loading: boolean;
  error: Error | null;
  refresh: () => void;
} {
  const query = useDbQuery(
    async (db) => (itemId === null ? null : getActiveMealDetail(db, itemId)),
    [itemId],
  );
  return {
    meal: query.data ?? null,
    loading: query.loading,
    error: query.error,
    refresh: query.refresh,
  };
}

/** Every active meal detail of a trip keyed by item id, for timeline rows and the overview. */
export function useTripMealDetails(tripId: string): {
  mealByItemId: Readonly<Record<string, MealDetail>>;
  loading: boolean;
  error: Error | null;
  refresh: () => void;
} {
  const query = useDbQuery(
    async (db) => {
      const details = await getActiveMealDetailsByTripId(db, tripId);
      return Object.fromEntries(details.map((detail) => [detail.id, detail]));
    },
    [tripId],
  );
  return {
    mealByItemId: query.data ?? {},
    loading: query.loading,
    error: query.error,
    refresh: query.refresh,
  };
}
