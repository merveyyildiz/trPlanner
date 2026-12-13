import type { NotificationAdapter } from './notifications-adapter.types';

// Web (and any platform without a local notification scheduler): reminders are still data that is
// created, edited and synced; nothing is ever scheduled (ADR 0020 Part 5). Every call is a no-op.
export const noopAdapter: NotificationAdapter = {
  isSupported: false,
  initialize: async () => {},
  getPermissionState: async () => 'unsupported',
  requestPermission: async () => 'unsupported',
  getExactAlarmState: async () => 'not_applicable',
  requestExactAlarmPermission: async () => {},
  listScheduled: async () => [],
  schedule: async () => {},
  cancel: async () => {},
  cancelAll: async () => {},
  scheduleTest: async () => {},
  addTapListener: () => () => {},
  getLastTap: () => null,
  clearLastTap: () => {},
};
