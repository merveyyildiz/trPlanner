export type ItemKind = 'meal' | 'transport' | 'stay' | 'place' | 'activity' | 'note';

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
  kindMeal: string;
  kindTransport: string;
  kindStay: string;
  kindPlace: string;
  kindActivity: string;
  kindNote: string;
};

// Kind colours are identical in both themes so a record looks the same everywhere.
const kindColors = {
  kindMeal: '#E8843A',
  kindTransport: '#4A7CC4',
  kindStay: '#8B6CC4',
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
  ...kindColors,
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
    case 'stay':
      return 'kindStay';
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

export const itemKinds: readonly ItemKind[] = [
  'meal',
  'transport',
  'stay',
  'place',
  'activity',
  'note',
];
