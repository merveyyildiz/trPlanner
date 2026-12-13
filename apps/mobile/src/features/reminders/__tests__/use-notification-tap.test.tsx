import { renderHook } from '@testing-library/react-native';

import { createFakeAdapter } from '../notifications/fake-adapter';
import { useNotificationTap } from '../use-notification-tap';

let mockAuthStatus: 'loading' | 'authenticated' | 'unauthenticated' = 'authenticated';
const mockRouter = { replace: jest.fn(), push: jest.fn(), navigate: jest.fn() };

jest.mock('@/features/auth/AuthProvider', () => ({
  useAuth: () => ({ status: mockAuthStatus }),
}));
jest.mock('@/features/data/DatabaseProvider', () => ({ useDb: () => ({}) }));
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useRootNavigationState: () => ({ key: 'root' }),
}));
jest.mock('@/ui', () => ({ useToast: () => ({ show: jest.fn() }) }));
jest.mock('../tap-route', () => ({
  createTapDeduper: () => () => true,
  resolveReminderTap: jest.fn(async () => ({
    kind: 'open',
    href: '/trips/t/days/d',
    message: null,
  })),
}));

const tap = {
  requestId: 'req-1',
  data: { v: 1, kind: 'reminder', reminderId: 'r', tripId: 't', target: 'item', targetId: 'i' },
};

beforeEach(() => {
  jest.clearAllMocks();
  mockAuthStatus = 'authenticated';
});

describe('useNotificationTap', () => {
  it('opens a last tap that launched the app while signed in, and clears it', async () => {
    const adapter = createFakeAdapter();
    adapter.lastTap = tap;
    renderHook(() => useNotificationTap(adapter));
    await Promise.resolve();
    await Promise.resolve();
    expect(adapter.lastTap).toBeNull();
    expect(mockRouter.replace).toHaveBeenCalledWith('/trips');
    expect(mockRouter.push).toHaveBeenCalledWith('/trips/t/days/d');
  });

  it('ignores and clears a last tap read while signed out, and registers no listener', async () => {
    mockAuthStatus = 'unauthenticated';
    const adapter = createFakeAdapter();
    adapter.lastTap = tap;
    const addListener = jest.spyOn(adapter, 'addTapListener');
    renderHook(() => useNotificationTap(adapter));
    await Promise.resolve();
    await Promise.resolve();
    expect(adapter.lastTap).toBeNull();
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(mockRouter.push).not.toHaveBeenCalled();
    expect(addListener).not.toHaveBeenCalled();
  });

  it('leaves the last tap alone while the session is still loading', () => {
    mockAuthStatus = 'loading';
    const adapter = createFakeAdapter();
    adapter.lastTap = tap;
    renderHook(() => useNotificationTap(adapter));
    expect(adapter.lastTap).toEqual(tap);
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });
});
