export type ItemKind = 'meal' | 'transport' | 'stay_event' | 'place' | 'activity' | 'note';

export type SemanticColors = {
  bg: string;
  surface: string;
  surfaceRaised: string;
  text: string;
  textMuted: string;
  accent: string;
  accentText: string;
  border: string;
  danger: string;
  warning: string;
  success: string;
  overlay: string;
  // Decorative coral for nodes and tracks only: white text on it fails 4.5:1, so fills that carry
  // text use `accent`.
  accentDecor: string;
  surfaceTint: string;
  outline: string;
  teal: string;
  kindMeal: string;
  // Darker meal orange for icons and text: `kindMeal` is ~2.6:1 on white, below 3:1 for icons.
  kindMealStrong: string;
  kindTransport: string;
  kindStayEvent: string;
  kindPlace: string;
  kindActivity: string;
  kindNote: string;
};

// Kind colours are identical in both themes so a record looks the same everywhere (only the meal
// glyph colour has a lighter dark-theme value, for contrast).
const kindColors = {
  kindMeal: '#E8843A',
  kindMealStrong: '#B85F1C',
  kindTransport: '#4A7CC4',
  kindStayEvent: '#8B6CC4',
  kindPlace: '#4AAF7C',
  kindActivity: '#C4A43A',
  kindNote: '#78716C',
} as const;

export const lightColors: SemanticColors = {
  bg: '#f9f9f9',
  surface: '#eeeeee',
  surfaceRaised: '#FFFFFF',
  text: '#1a1c1c',
  textMuted: '#59413e',
  accent: '#AE3026',
  accentText: '#FFFFFF',
  border: '#e2e2e2',
  danger: '#BA1A1A',
  warning: '#C48B2A',
  success: '#006B57',
  overlay: 'rgba(37, 24, 23, 0.4)',
  accentDecor: '#FF6B5B',
  surfaceTint: '#FFF0EE',
  outline: '#8C716D',
  teal: '#006B5F',
  ...kindColors,
};

export const darkColors: SemanticColors = {
  bg: '#1A1110',
  surface: '#241C1B',
  surfaceRaised: '#2E2523',
  text: '#F5DEDA',
  textMuted: '#D0BFBB',
  accent: '#FFB4A9',
  accentText: '#5E1510',
  border: '#534341',
  danger: '#FFB4AB',
  warning: '#FFD08A',
  success: '#54DCBA',
  overlay: 'rgba(0, 0, 0, 0.6)',
  accentDecor: '#FF8A7C',
  surfaceTint: '#2A2120',
  outline: '#A08C88',
  teal: '#54DCBA',
  ...kindColors,
  // The light-theme meal orange is ~2.5:1 on the dark surfaces; this lighter one clears 3:1.
  kindMealStrong: '#F0A060',
};

// Tints for kind chips and banners. Expects a 6-digit hex token and an opacity in 0..1.
export function withOpacity(hex: string, opacity: number): string {
  const alpha = Math.round(Math.min(Math.max(opacity, 0), 1) * 255)
    .toString(16)
    .padStart(2, '0');
  return `${hex}${alpha}`;
}

export function kindColorKey(kind: ItemKind): keyof SemanticColors {
  switch (kind) {
    case 'meal':
      return 'kindMeal';
    case 'transport':
      return 'kindTransport';
    case 'stay_event':
      return 'kindStayEvent';
    case 'place':
      return 'kindPlace';
    case 'activity':
      return 'kindActivity';
    case 'note':
      return 'kindNote';
    default: {
      const unreachable: never = kind;
      return unreachable;
    }
  }
}

/** Colour for a kind's icon or text: tints use `kindColorKey`, glyphs use this (meal is darker). */
export function kindIconColorKey(kind: ItemKind): keyof SemanticColors {
  return kind === 'meal' ? 'kindMealStrong' : kindColorKey(kind);
}

export const itemKinds: readonly ItemKind[] = [
  'meal',
  'transport',
  'stay_event',
  'place',
  'activity',
  'note',
];
