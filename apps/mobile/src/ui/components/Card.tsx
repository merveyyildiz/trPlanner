import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { useTheme } from '../theme';
import { PressableScale } from './PressableScale';

type CardBaseProps = {
  children: ReactNode;
  elevated?: boolean;
};

export type CardProps =
  | (CardBaseProps & { onPress?: undefined; accessibilityLabel?: string })
  // A pressable card has no visible text role of its own, so it must carry a label.
  | (CardBaseProps & { onPress: () => void; accessibilityLabel: string });

export function Card({ children, elevated = false, onPress, accessibilityLabel }: CardProps) {
  const theme = useTheme();
  const containerStyle = [
    styles.base,
    {
      padding: theme.space.lg,
      borderRadius: theme.radius.lg,
      borderColor: theme.color.border,
      // Flat cards share the page background and are told apart by their border, like the
      // Genel Bakış rows; only an elevated card is lifted onto a raised surface.
      backgroundColor: elevated ? theme.color.surfaceRaised : 'transparent',
    },
    elevated ? theme.elevation.md : theme.elevation.none,
  ];

  if (onPress === undefined) {
    return (
      <View accessibilityLabel={accessibilityLabel} style={containerStyle}>
        {children}
      </View>
    );
  }

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={containerStyle}
    >
      {children}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  // Same 1px border as the Genel Bakış rows and note cards; a hairline reads as a faint shadow.
  base: {
    borderWidth: 1,
  },
});
