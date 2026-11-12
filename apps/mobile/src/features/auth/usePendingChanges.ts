export type PendingChanges = { hasPending: boolean; count: number };

// Placeholder until the Phase 3 outbox exists; the logout flow already honours the contract.
export function usePendingChanges(): PendingChanges {
  return { hasPending: false, count: 0 };
}
