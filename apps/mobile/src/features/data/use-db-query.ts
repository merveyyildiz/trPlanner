import { useCallback, useEffect, useRef, useState } from 'react';
import type { SQLiteDatabase } from 'expo-sqlite';

import { subscribeToDataChanges } from './data-events';
import { useDb } from './DatabaseProvider';

export type DbQueryState<T> = {
  data: T | null;
  // True only until the first result: later refreshes keep showing the rows already on screen.
  loading: boolean;
  error: Error | null;
  refresh: () => void;
};

/** Runs a read against SQLite and re-runs it whenever local writes or sync change the data. */
export function useDbQuery<T>(
  query: (db: SQLiteDatabase) => Promise<T>,
  deps: readonly unknown[],
): DbQueryState<T> {
  const db = useDb();
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const latest = useRef(0);
  const queryRef = useRef(query);
  queryRef.current = query;

  // `deps` is the caller's key for the query; the query function itself is read through a ref.
  const load = useCallback(() => {
    const ticket = ++latest.current;
    queryRef
      .current(db)
      .then((result) => {
        if (ticket === latest.current) {
          setData(result);
          setError(null);
          setLoading(false);
        }
      })
      .catch((reason: unknown) => {
        if (ticket === latest.current) {
          setError(reason instanceof Error ? reason : new Error('Query failed'));
          setLoading(false);
        }
      });
  }, [db, ...deps]);

  useEffect(() => {
    load();
    const unsubscribe = subscribeToDataChanges(load);
    return () => {
      // Invalidate in-flight reads so a late result cannot set state after unmount.
      latest.current += 1;
      unsubscribe();
    };
  }, [load]);

  return { data, loading, error, refresh: load };
}
