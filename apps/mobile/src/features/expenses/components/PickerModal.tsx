import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text, useTheme } from '@/ui';

export type PickerModalProps = {
  visible: boolean;
  title: string;
  onDismiss: () => void;
  children: ReactNode;
};

/**
 * A picker that opens from inside a form. It is a plain RN Modal on purpose: the app's bottom
 * sheet renders through a portal host that sits behind any other Modal on native, so a Sheet
 * opened from a form would be hidden by it.
 */
export function PickerModal({ visible, title, onDismiss, children }: PickerModalProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal
      visible={visible}
      animationType="slide"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onDismiss}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[styles.flex, { backgroundColor: theme.color.surfaceRaised }]}
      >
        <View
          style={[
            styles.header,
            {
              paddingHorizontal: theme.space.lg,
              borderBottomColor: theme.color.border,
              paddingTop: insets.top,
            },
          ]}
        >
          <Text variant="titleMedium" accessibilityRole="header" style={styles.flex}>
            {title}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Kapat"
            onPress={onDismiss}
            style={[styles.close, { minHeight: theme.minTouchTarget }]}
          >
            <Text variant="labelLarge" tone="accent">
              Kapat
            </Text>
          </Pressable>
        </View>
        <View
          style={[
            styles.flex,
            {
              padding: theme.space.lg,
              gap: theme.space.md,
              paddingBottom: theme.space.lg + insets.bottom,
            },
          ]}
        >
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 56,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  close: { justifyContent: 'center', paddingLeft: 12 },
});
