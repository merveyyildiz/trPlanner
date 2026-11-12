import type { TextStyle } from 'react-native';

// RN selects custom fonts by family name, not weight, so each weight is its own family.
export const fontFamily = {
  displaySemiBold: 'Outfit_600SemiBold',
  displayBold: 'Outfit_700Bold',
  bodyRegular: 'Inter_400Regular',
  bodyMedium: 'Inter_500Medium',
  bodySemiBold: 'Inter_600SemiBold',
} as const;

export type TypeVariant =
  | 'displayLarge'
  | 'displayMedium'
  | 'displaySmall'
  | 'titleLarge'
  | 'titleMedium'
  | 'bodyLarge'
  | 'bodyMedium'
  | 'bodySmall'
  | 'labelLarge'
  | 'labelMedium'
  | 'labelSmall';

type TypeStyle = Required<
  Pick<TextStyle, 'fontFamily' | 'fontSize' | 'lineHeight' | 'letterSpacing'>
>;

function style(
  family: string,
  size: number,
  lineHeightMultiplier: number,
  letterSpacing: number,
): TypeStyle {
  return {
    fontFamily: family,
    fontSize: size,
    lineHeight: Math.round(size * lineHeightMultiplier),
    letterSpacing,
  };
}

export const type: Record<TypeVariant, TypeStyle> = {
  displayLarge: style(fontFamily.displayBold, 32, 1.1, -0.64),
  displayMedium: style(fontFamily.displaySemiBold, 24, 1.15, -0.24),
  displaySmall: style(fontFamily.displaySemiBold, 20, 1.2, 0),
  titleLarge: style(fontFamily.bodySemiBold, 18, 1.3, 0),
  titleMedium: style(fontFamily.bodySemiBold, 16, 1.3, 0),
  bodyLarge: style(fontFamily.bodyRegular, 16, 1.5, 0),
  bodyMedium: style(fontFamily.bodyRegular, 14, 1.5, 0.14),
  bodySmall: style(fontFamily.bodyRegular, 12, 1.4, 0.24),
  labelLarge: style(fontFamily.bodyMedium, 14, 1.3, 0.28),
  labelMedium: style(fontFamily.bodyMedium, 12, 1.3, 0.36),
  labelSmall: style(fontFamily.bodyMedium, 10, 1.2, 0.4),
};
