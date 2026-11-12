import { useSync } from '@/features/sync/SyncProvider';

export type PendingChanges = { hasPending: boolean; count: number };

// Unsynced outbox entries; the logout flow warns before they would be lost.
export function usePendingChanges(): PendingChanges {
  const { pendingCount } = useSync();
  return { hasPending: pendingCount > 0, count: pendingCount };
}
