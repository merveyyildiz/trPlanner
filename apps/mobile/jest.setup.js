// lucide-react-native ships ESM-only (.mjs) that Jest does not transform; icons are purely
// visual here, so every icon renders nothing. Accessible names never come from icons.
jest.mock('lucide-react-native', () => {
  const Icon = () => null;
  return new Proxy(
    { __esModule: true },
    { get: (target, name) => (name in target ? target[name] : Icon) },
  );
});

// Reanimated 4 cannot initialise without its native runtime, and its official Jest mock
// fails to boot with the New Architecture JS fallback. Components only use the small
// surface below, so a hand-written mock keeps tests honest about behaviour (not animation).
jest.mock('react-native-reanimated', () => {
  const React = require('react');
  const { View } = require('react-native');

  const identity = (value) => value;
  const bezier = () => (t) => t;

  return {
    __esModule: true,
    default: {
      View,
      createAnimatedComponent: identity,
    },
    Easing: { bezier, ease: identity, inOut: () => identity },
    useSharedValue: (initial) => React.useRef({ value: initial }).current,
    useAnimatedStyle: (factory) => factory(),
    useReducedMotion: () => false,
    withTiming: identity,
    withRepeat: identity,
    cancelAnimation: () => undefined,
  };
});

// expo-notifications needs its native module at import time. Tests of the reconcile engine inject a
// fake adapter instead; this stub only keeps modules that import the real adapter loadable.
jest.mock('expo-notifications', () => ({
  AndroidImportance: { HIGH: 4 },
  SchedulableTriggerInputTypes: { DATE: 'date', TIME_INTERVAL: 'timeInterval' },
  DEFAULT_ACTION_IDENTIFIER: 'expo.modules.notifications.actions.DEFAULT',
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(async () => null),
  getPermissionsAsync: jest.fn(async () => ({ status: 'undetermined' })),
  requestPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  getExactAlarmPermissionsAsync: jest.fn(async () => ({ granted: true })),
  requestExactAlarmPermissionsAsync: jest.fn(async () => ({ granted: true })),
  getAllScheduledNotificationsAsync: jest.fn(async () => []),
  scheduleNotificationAsync: jest.fn(async () => 'id'),
  cancelScheduledNotificationAsync: jest.fn(async () => undefined),
  cancelAllScheduledNotificationsAsync: jest.fn(async () => undefined),
  dismissAllNotificationsAsync: jest.fn(async () => undefined),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  getLastNotificationResponse: jest.fn(() => null),
  clearLastNotificationResponse: jest.fn(),
}));

// Components read insets from context; a provider is not needed to test them.
jest.mock(
  'react-native-safe-area-context',
  () => require('react-native-safe-area-context/jest/mock').default,
);
