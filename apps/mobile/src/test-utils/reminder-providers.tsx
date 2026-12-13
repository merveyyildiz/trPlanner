import type { ReactNode } from 'react';

import { ReminderUiProvider } from '@/features/reminders/components/ReminderUiProvider';
import {
  RemindersContext,
  type RemindersContextValue,
} from '@/features/reminders/RemindersProvider';

// A static stand-in for RemindersProvider: tests choose the permission / platform state directly
// instead of driving the reconcile engine. ReminderUiProvider on top is the real one.

export function reminderPlatformValue(
  overrides: Partial<RemindersContextValue> = {},
): RemindersContextValue {
  return {
    isSupported: true,
    permission: 'granted',
    exactAlarm: 'not_applicable',
    deviceTimeZone: 'America/Los_Angeles',
    lastResult: null,
    prePromptSeen: true,
    exactHintDismissed: false,
    markPrePromptSeen: jest.fn(async () => undefined),
    dismissExactHint: jest.fn(async () => undefined),
    requestPermission: jest.fn(async () => 'granted' as const),
    openSettings: jest.fn(),
    requestExactAlarm: jest.fn(async () => undefined),
    reconcileNow: jest.fn(async () => undefined),
    scheduleTestNotification: jest.fn(async () => undefined),
    ...overrides,
  };
}

export function ReminderTestProviders({
  platform = reminderPlatformValue(),
  children,
}: {
  platform?: RemindersContextValue;
  children: ReactNode;
}) {
  return (
    <RemindersContext.Provider value={platform}>
      <ReminderUiProvider>{children}</ReminderUiProvider>
    </RemindersContext.Provider>
  );
}
