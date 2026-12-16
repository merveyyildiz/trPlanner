// The seam between the reconcile engine and the OS (ADR 0020). The engine only talks to this
// interface, so it is tested against a fake and `expo-notifications` never reaches the web bundle.

/** Every notification this app schedules for a reminder has an identifier with this prefix. */
export const REMINDER_KEY_PREFIX = 'rem:';
// Android freezes a channel's sound and importance once it exists on the device, so a channel that
// was created silent can only be fixed with a new id (v1 'reminders' had no sound).
export const REMINDER_CHANNEL_ID = 'reminders-v2';
export const LEGACY_REMINDER_CHANNEL_ID = 'reminders';

export type PermissionState = 'undetermined' | 'granted' | 'denied' | 'unsupported';

/** `not_applicable`: not Android 12+, or no way to ask. `denied` makes Android deliver inexactly. */
export type ExactAlarmState = 'granted' | 'denied' | 'not_applicable';

/** Notification `data`: ids only, no content (the route is resolved from SQLite at tap time). */
export interface ReminderNotificationData {
  v: 1;
  kind: 'reminder';
  reminderId: string;
  tripId: string;
  target: 'item' | 'stay';
  targetId: string;
}

export interface ScheduleRequest {
  /** Deterministic key (`rem:...`), used as the OS identifier so a re-schedule replaces. */
  key: string;
  title: string;
  body: string;
  /** Absolute instant, ISO UTC: the device timezone can never move it. */
  fireAt: string;
  data: ReminderNotificationData;
}

export interface ScheduledEntry {
  identifier: string;
  /** What the OS holds as data, unvalidated. */
  data: unknown;
}

/** A tap on a notification (default action only). */
export interface NotificationTap {
  /** The OS request identifier: for reminders, the deterministic key. */
  requestId: string;
  data: unknown;
}

export interface NotificationAdapter {
  readonly isSupported: boolean;
  /** Foreground handler + Android channel. Idempotent; must run before any schedule or permission ask. */
  initialize(): Promise<void>;
  getPermissionState(): Promise<PermissionState>;
  requestPermission(): Promise<PermissionState>;
  getExactAlarmState(): Promise<ExactAlarmState>;
  /** Opens the system "Alarms & reminders" page; never blocks anything. */
  requestExactAlarmPermission(): Promise<void>;
  /** Everything the OS has pending (the reconcile engine filters to its own prefix). */
  listScheduled(): Promise<ScheduledEntry[]>;
  schedule(request: ScheduleRequest): Promise<void>;
  cancel(key: string): Promise<void>;
  /** Cancels every pending notification and clears delivered ones from the tray (logout). */
  cancelAll(): Promise<void>;
  /** Dev tool: a one-off notification not linked to any reminder. */
  scheduleTest(inSeconds: number): Promise<void>;
  addTapListener(listener: (tap: NotificationTap) => void): () => void;
  /** The tap that launched the app from a killed state, if any (cold start). */
  getLastTap(): NotificationTap | null;
  clearLastTap(): void;
}
