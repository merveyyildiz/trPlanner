import { StyleSheet, View } from 'react-native';
import type { LucideIcon } from 'lucide-react-native';

import { useTheme } from '../theme';
import { Button } from './Button';
import { Text } from './Text';

export type EmptyStateProps = {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: { label: string; onPress: () => void };
};

const ICON_SIZE = 40;

export function EmptyState({ icon: Icon, title, description, action }: EmptyStateProps) {
  const theme = useTheme();
  return (
    <View
      accessible
      accessibilityLabel={description !== undefined ? `${title}. ${description}` : title}
      style={[styles.container, { padding: theme.space.xl, gap: theme.space.md }]}
    >
      <Icon size={ICON_SIZE} color={theme.color.textMuted} strokeWidth={1.5} />
      <Text variant="displaySmall" style={styles.centered}>
        {title}
      </Text>
      {description !== undefined ? (
        <Text variant="bodyMedium" tone="textMuted" style={styles.centered}>
          {description}
        </Text>
      ) : null}
      {action !== undefined ? (
        <View style={{ marginTop: theme.space.sm }}>
          <Button label={action.label} onPress={action.onPress} />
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
