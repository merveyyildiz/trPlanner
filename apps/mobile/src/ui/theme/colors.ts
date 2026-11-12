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
  bg: '#FAFAF7',
  surface: '#F2F0EB',
  surfaceRaised: '#FFFFFF',
  text: '#1C1917',
  textMuted: '#78716C',
  accent: '#C4654A',
  accentText: '#FFFFFF',
  border: '#E7E5E0',
  danger: '#C43333',
  warning: '#C48B2A',
  success: '#3D7A5F',
  overlay: 'rgba(28, 25, 23, 0.4)',
  ...kindColors,
};

export const darkColors: SemanticColors = {
  bg: '#141210',
  surface: '#1E1C19',
  surfaceRaised: '#292622',
  text: '#E8E4DA',
  textMuted: '#9C9789',
  accent: '#D4795E',
  accentText: '#141210',
  border: '#33302B',
  danger: '#E85454',
  warning: '#D4A03A',
  success: '#4AAF7C',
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
