import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';

import {
  LEGACY_REMINDER_CHANNEL_ID,
  REMINDER_CHANNEL_ID,
  type ExactAlarmState,
  type NotificationAdapter,
  type NotificationTap,
  type PermissionState,
} from './notifications-adapter.types';

export * from './notifications-adapter.types';

// Android 12 (API 31) introduced the exact-alarm special access.
const EXACT_ALARM_API_LEVEL = 31;

function mapPermission(status: string): PermissionState {
  return status === 'granted' || status === 'denied' ? status : 'undetermined';
}

function toTap(response: Notifications.NotificationResponse | null): NotificationTap | null {
  if (response === null) return null;
  // Only a plain tap on the notification; action buttons are not used.
  if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return null;
  const { request } = response.notification;
  return { requestId: request.identifier, data: request.content.data };
}

let initialized: Promise<void> | null = null;

async function initializeOnce(): Promise<void> {
  // Shown while the app is open too (banner + list + sound).
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
  if (Platform.OS === 'android') {
    // The channel must exist before the first permission prompt and before any schedule; only its
    // name and description can change later, so the id is chosen once.
    await Notifications.deleteNotificationChannelAsync(LEGACY_REMINDER_CHANNEL_ID);
    await Notifications.setNotificationChannelAsync(REMINDER_CHANNEL_ID, {
      name: 'Hatırlatmalar',
      description: 'Uçuş, rezervasyon ve giriş saatleri için hatırlatmalar',
      importance: Notifications.AndroidImportance.HIGH,
      // No `sound` key on purpose: absent means the system default; a string is read as the file
      // name of a custom sound and logs "not found in native app".
      vibrationPattern: [0, 250, 250, 250],
    });
  }
}

export const notificationAdapter: NotificationAdapter = {
  isSupported: true,
  initialize: () => {
    initialized ??= initializeOnce().catch((error: unknown) => {
      initialized = null;
      throw error;
    });
    return initialized;
  },
  async getPermissionState() {
    return mapPermission((await Notifications.getPermissionsAsync()).status);
  },
  async requestPermission() {
    await notificationAdapter.initialize();
    const result = await Notifications.requestPermissionsAsync({
      ios: { allowAlert: true, allowSound: true, allowBadge: false },
    });
    return mapPermission(result.status);
  },
  async getExactAlarmState(): Promise<ExactAlarmState> {
    if (Platform.OS !== 'android' || Number(Platform.Version) < EXACT_ALARM_API_LEVEL) {
      return 'not_applicable';
    }
    try {
      const result = await Notifications.getExactAlarmPermissionsAsync();
      return result.granted ? 'granted' : 'denied';
    } catch {
      return 'not_applicable';
    }
  },
  async requestExactAlarmPermission() {
    try {
      await Notifications.requestExactAlarmPermissionsAsync();
    } catch {
      // Rejects when the permission is not declared; nothing the user can do from here.
    }
  },
  async listScheduled() {
    const requests = await Notifications.getAllScheduledNotificationsAsync();
    return requests.map((request) => ({
      identifier: request.identifier,
      data: request.content.data,
    }));
  },
  async schedule(request) {
    // Re-scheduling an existing identifier replaces it, so a crash mid-reconcile cannot duplicate.
    await Notifications.scheduleNotificationAsync({
      identifier: request.key,
      content: {
        title: request.title,
        body: request.body,
        data: { ...request.data },
        sound: 'default',
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: new Date(request.fireAt),
        channelId: REMINDER_CHANNEL_ID,
      },
    });
  },
  async cancel(key) {
    await Notifications.cancelScheduledNotificationAsync(key);
  },
  async cancelAll() {
    await Notifications.cancelAllScheduledNotificationsAsync();
    // A delivered notification of the previous account must not be tappable either.
    await Notifications.dismissAllNotificationsAsync();
  },
  async scheduleTest(inSeconds) {
    await notificationAdapter.initialize();
    await Notifications.scheduleNotificationAsync({
      identifier: `dev:test:${Date.now()}`,
      content: { title: 'Test bildirimi', body: 'Bildirimler çalışıyor.', sound: 'default' },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: Math.max(1, inSeconds),
        channelId: REMINDER_CHANNEL_ID,
      },
    });
  },
  addTapListener(listener) {
    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      const tap = toTap(response);
      if (tap !== null) listener(tap);
    });
    return () => subscription.remove();
  },
  getLastTap() {
    return toTap(Notifications.getLastNotificationResponse());
  },
  clearLastTap() {
    Notifications.clearLastNotificationResponse();
  },
};
