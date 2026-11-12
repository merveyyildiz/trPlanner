import { Easing } from 'react-native';

export const duration = {
  fast: 150,
  normal: 200,
  slow: 300,
  // Press feedback is shorter than a transition so it never feels laggy.
  press: 90,
} as const;

export const easing = {
  standard: Easing.bezier(0.23, 1, 0.32, 1),
  enter: Easing.bezier(0.22, 1, 0.36, 1),
  exit: Easing.bezier(0.4, 0, 1, 1),
} as const;

export const pressFeedback = {
  scale: 0.98,
  opacity: 0.85,
} as const;

export const sheetSpring = {
  damping: 20,
  stiffness: 200,
} as const;
