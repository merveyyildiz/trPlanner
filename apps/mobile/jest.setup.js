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
