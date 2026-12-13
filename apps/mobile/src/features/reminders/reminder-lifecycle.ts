import { cancelAllReminderNotifications } from './notifications/cancel-all';
import type { NotificationAdapter } from './notifications/notifications-adapter.types';

// AuthProvider sits above RemindersProvider in the tree, so it cannot use the provider's context.
// The mounted provider registers its reconciler's `stopAndDrain` here instead.
const stoppers = new Set<() => Promise<void>>();

/** Returns the unregister function (call it in the effect cleanup). */
export function registerReminderStopper(stop: () => Promise<void>): () => void {
  stoppers.add(stop);
  return () => {
    stoppers.delete(stop);
  };
}

/**
 * Logout / session expiry: stop the reconciler and wait for the run in flight, then cancel every
 * notification. Cancelling first would let a slow run keep scheduling this account's reminders
 * afterwards.
 */
export async function stopRemindersAndCancelAll(adapter: NotificationAdapter): Promise<void> {
  await Promise.all(
    [...stoppers].map(async (stop) => {
      try {
        await stop();
      } catch {
        // A failing run must not block signing out.
      }
    }),
  );
  await cancelAllReminderNotifications(adapter);
}
