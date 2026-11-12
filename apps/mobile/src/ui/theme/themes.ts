import { darkColors, lightColors, type SemanticColors } from './colors';
import { elevation } from './elevation';
import { duration, easing, pressFeedback, sheetSpring } from './motion';
import { radius } from './radius';
import { minTouchTarget, space } from './spacing';
import { type } from './typography';

export type ColorScheme = 'light' | 'dark';

export type Theme = {
  scheme: ColorScheme;
  color: SemanticColors;
  space: typeof space;
  radius: typeof radius;
  type: typeof type;
  duration: typeof duration;
  easing: typeof easing;
  pressFeedback: typeof pressFeedback;
  sheetSpring: typeof sheetSpring;
  elevation: typeof elevation;
  minTouchTarget: number;
};

const shared = {
  space,
  radius,
  type,
  duration,
  easing,
  pressFeedback,
  sheetSpring,
  elevation,
  minTouchTarget,
};

export const lightTheme: Theme = { scheme: 'light', color: lightColors, ...shared };
export const darkTheme: Theme = { scheme: 'dark', color: darkColors, ...shared };
