import { useEffect, useRef } from 'react';
import { useRootNavigationState, useRouter } from 'expo-router';

import { useAuth } from '@/features/auth/AuthProvider';
import { useDb } from '@/features/data/DatabaseProvider';
import { useToast } from '@/ui';

import type {
  NotificationAdapter,
  NotificationTap,
} from './notifications/notifications-adapter.types';
import { createTapDeduper, resolveReminderTap } from './tap-route';

// Module-level so a remount of the (app) layout does not reopen the tap that was just handled.
const shouldHandle = createTapDeduper();

/**
 * Opens the tapped reminder's item on its day, from a warm app (listener) and from a killed one
 * (the last notification response). Mounted inside `app/(app)`, so the user is signed in and the
 * database is open and owned by this account before any tap is resolved.
 */
export function useNotificationTap(adapter: NotificationAdapter): void {
  const db = useDb();
  const router = useRouter();
  const toast = useToast();
  const authStatus = useAuth().status;
  const navigationReady = useRootNavigationState()?.key !== undefined;
  const handlerRef = useRef<(tap: NotificationTap, cold: boolean) => Promise<void>>(async () => {});

  handlerRef.current = async (tap, cold) => {
    if (!shouldHandle(tap.requestId, Date.now())) return;
    const destination = await resolveReminderTap(db, tap.data);
    if (destination === null) return;
    if (cold) {
      // Build the stack trips list -> destination so Back behaves normally.
      router.replace('/trips');
      if (destination.href !== '/trips') router.push(destination.href);
    } else {
      router.navigate(destination.href);
    }
    if (destination.message !== null) toast.show({ message: destination.message });
  };

  useEffect(() => {
    if (!navigationReady || authStatus === 'loading') return;
    const last = adapter.getLastTap();
    if (authStatus === 'unauthenticated') {
      // Spec S6: a tap while signed out is ignored. Clearing it stops it from opening after the
      // next sign-in, possibly into another account.
      if (last !== null) adapter.clearLastTap();
      return;
    }
    if (last !== null) {
      adapter.clearLastTap();
      void handlerRef.current(last, true);
    }
    return adapter.addTapListener((tap) => void handlerRef.current(tap, false));
  }, [adapter, navigationReady, authStatus]);
}
