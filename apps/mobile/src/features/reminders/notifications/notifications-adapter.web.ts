import { noopAdapter } from './noop-adapter';
import type { NotificationAdapter } from './notifications-adapter.types';

export * from './notifications-adapter.types';
export const notificationAdapter: NotificationAdapter = noopAdapter;
