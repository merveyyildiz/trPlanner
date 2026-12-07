import { useDbQuery } from '@/features/data/use-db-query';

import { getActiveTransport } from './repository';
import type { TransportDetail } from './types';

/**
 * The detail of a transport item. `transport` is null when the item has none (a legacy item, or the
 * brief window before the detail syncs in) and when the item is deleted or no longer a transport:
 * readers then show a generic item.
 */
export function useTransportDetail(itemId: string | null): {
  transport: TransportDetail | null;
  loading: boolean;
  error: Error | null;
  refresh: () => void;
} {
  const query = useDbQuery(
    async (db) => (itemId === null ? null : getActiveTransport(db, itemId)),
    [itemId],
  );
  return {
    transport: query.data ?? null,
    loading: query.loading,
    error: query.error,
    refresh: query.refresh,
  };
}
