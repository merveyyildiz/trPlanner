import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';

import { useTheme } from '../theme';
import { Text } from './Text';

export type ScreenProps = {
  children: ReactNode;
  title?: string;
  scroll?: boolean;
  // Screens under a native header or tab bar already clear those insets.
  edges?: readonly Edge[];
};

const DEFAULT_EDGES: readonly Edge[] = ['top', 'left', 'right', 'bottom'];

export function Screen({ children, title, scroll = false, edges = DEFAULT_EDGES }: ScreenProps) {
  const theme = useTheme();

  const header =
    title !== undefined ? (
      <Text variant="displayMedium" accessibilityRole="header">
        {title}
      </Text>
    ) : null;

  const padding = { padding: theme.space.lg, gap: theme.space.lg };

  return (
    <SafeAreaView
      edges={edges}
      style={[styles.fill, { backgroundColor: theme.color.surfaceRaised }]}
    >
      {/* iOS needs padding to lift content over the keyboard; Android resizes the window itself. */}
      <KeyboardAvoidingView
        style={styles.fill}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {scroll ? (
          <ScrollView
            contentContainerStyle={padding}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
          >
            {header}
            {children}
          </ScrollView>
        ) : (
          <View style={[styles.fill, padding]}>
            {header}
            {children}
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
});
