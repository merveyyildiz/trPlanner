import { Modal, Pressable, StyleSheet, View } from 'react-native';

import { useTheme } from '../theme';
import { Text } from './Text';

export type DialogAction = {
  label: string;
  onPress: () => void;
  tone?: 'default' | 'primary' | 'danger';
};

export type DialogProps = {
  visible: boolean;
  title: string;
  message?: string;
  actions: readonly DialogAction[];
  /** Android back button / backdrop. Usually the cancelling action. */
  onRequestClose: () => void;
};

// A plain Modal rather than a bottom sheet: dialogs are short decisions, they work on web and
// native, and they trap focus for screen readers.
export function Dialog({ visible, title, message, actions, onRequestClose }: DialogProps) {
  const theme = useTheme();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onRequestClose}>
      <Pressable
        accessible={false}
        style={[styles.backdrop, { backgroundColor: theme.color.overlay }]}
        onPress={onRequestClose}
      >
        <Pressable
          accessibilityViewIsModal
          onPress={(event) => event.stopPropagation()}
          style={[
            styles.panel,
            {
              backgroundColor: theme.color.surfaceRaised,
              borderRadius: theme.radius.xl,
              padding: theme.space.lg,
              gap: theme.space.md,
            },
          ]}
        >
          <Text variant="titleLarge" accessibilityRole="header">
            {title}
          </Text>
          {message !== undefined ? (
            <Text variant="bodyMedium" tone="textMuted">
              {message}
            </Text>
          ) : null}
          <View style={{ gap: theme.space.sm }}>
            {actions.map((action) => (
              <Pressable
                key={action.label}
                accessibilityRole="button"
                accessibilityLabel={action.label}
                onPress={action.onPress}
                style={[
                  styles.action,
                  {
                    minHeight: theme.minTouchTarget,
                    borderRadius: theme.radius.md,
                    backgroundColor:
                      action.tone === 'primary' ? theme.color.accent : theme.color.surface,
                  },
                ]}
              >
                <Text
                  variant="labelLarge"
                  tone={
                    action.tone === 'primary'
                      ? 'accentText'
                      : action.tone === 'danger'
                        ? 'danger'
                        : 'text'
                  }
                >
                  {action.label}
                </Text>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  panel: {
    width: '100%',
    maxWidth: 420,
  },
  action: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
});
