// Metro picks `notifications-adapter.native.ts` on iOS/Android and `notifications-adapter.web.ts`
// on web. This file is the TypeScript view and the fallback for any other platform: no-op.
import { noopAdapter } from './noop-adapter';
import type { NotificationAdapter } from './notifications-adapter.types';

export * from './notifications-adapter.types';
export const notificationAdapter: NotificationAdapter = noopAdapter;
