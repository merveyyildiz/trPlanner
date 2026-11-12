import type { Stack } from 'expo-router';
import type { ComponentProps } from 'react';

import { useTheme } from './theme';

type StackScreenOptions = Extract<
  NonNullable<ComponentProps<typeof Stack>['screenOptions']>,
  object
>;

// Native headers follow platform conventions but are coloured and typed from tokens.
export function useStackScreenOptions(): StackScreenOptions {
  const theme = useTheme();
  return {
    headerStyle: { backgroundColor: theme.color.bg },
    headerTintColor: theme.color.accent,
    headerTitleStyle: {
      fontFamily: theme.type.titleMedium.fontFamily,
      color: theme.color.text,
    },
    headerShadowVisible: false,
    contentStyle: { backgroundColor: theme.color.bg },
  };
}
