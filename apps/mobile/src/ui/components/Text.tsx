import { Text as RNText, type TextProps as RNTextProps } from 'react-native';

import { useTheme, type SemanticColors, type TypeVariant } from '../theme';

type TextTone = Extract<
  keyof SemanticColors,
  'text' | 'textMuted' | 'accent' | 'accentText' | 'danger' | 'warning' | 'success'
>;

export type TextProps = RNTextProps & {
  variant?: TypeVariant;
  tone?: TextTone;
};

export function Text({ variant = 'bodyMedium', tone = 'text', style, ...rest }: TextProps) {
  const theme = useTheme();
  return (
    <RNText
      // Only the tiniest decorative label may cap font scaling (tokens.md).
      maxFontSizeMultiplier={variant === 'labelSmall' ? 1.5 : undefined}
      style={[theme.type[variant], { color: theme.color[tone] }, style]}
      {...rest}
    />
  );
}
