import { StyleSheet, View } from 'react-native';
import { CircleAlert } from 'lucide-react-native';

import { useTheme } from '../theme';
import { Button } from './Button';
import { Text } from './Text';

export type ErrorStateProps = {
  message: string;
  onRetry?: () => void;
  title?: string;
  /** Retry button text; English by default (the shared default), screens pass Turkish. */
  retryLabel?: string;
};

const ICON_SIZE = 40;

export function ErrorState({
  message,
  onRetry,
  title = 'That did not work',
  retryLabel = 'Try again',
}: ErrorStateProps) {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="alert"
      style={[styles.container, { padding: theme.space.xl, gap: theme.space.md }]}
    >
      <CircleAlert size={ICON_SIZE} color={theme.color.danger} strokeWidth={1.5} />
      <Text variant="displaySmall" style={styles.centered}>
        {title}
      </Text>
      <Text variant="bodyMedium" tone="textMuted" style={styles.centered}>
        {message}
      </Text>
      {onRetry !== undefined ? (
        <View style={{ marginTop: theme.space.sm }}>
          <Button label={retryLabel} variant="secondary" onPress={onRetry} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  centered: {
    textAlign: 'center',
  },
});
