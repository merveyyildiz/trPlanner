import type { NotificationAdapter } from './notifications-adapter.types';

/** Logout / session expiry: nothing of this account may stay on the phone. */
export async function cancelAllReminderNotifications(adapter: NotificationAdapter): Promise<void> {
  try {
    await adapter.cancelAll();
  } catch {
    // Best effort: a failing OS call must never block signing out.
  }
}
