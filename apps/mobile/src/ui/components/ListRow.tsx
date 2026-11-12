import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { ChevronRight, type LucideIcon } from 'lucide-react-native';

import { useTheme } from '../theme';
import { PressableScale } from './PressableScale';
import { Text } from './Text';

export type ListRowProps = {
  title: string;
  subtitle?: string;
  icon?: LucideIcon;
  trailing?: ReactNode;
  onPress?: () => void;
  selected?: boolean;
  accessibilityHint?: string;
};

const ICON_SIZE = 24;

export function ListRow({
  title,
  subtitle,
  icon: Icon,
  trailing,
  onPress,
  selected = false,
  accessibilityHint,
}: ListRowProps) {
  const theme = useTheme();
  const interactive = onPress !== undefined;

  const content = (
    <>
      {Icon !== undefined ? (
        <View style={{ width: ICON_SIZE, marginRight: theme.space.md }}>
          <Icon size={ICON_SIZE} color={theme.color.textMuted} strokeWidth={2} />
        </View>
      ) : null}
      <View style={styles.body}>
        <Text variant="bodyLarge">{title}</Text>
        {subtitle !== undefined ? (
          <Text variant="bodyMedium" tone="textMuted">
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing}
      {interactive && trailing === undefined ? (
        <ChevronRight size={ICON_SIZE} color={theme.color.textMuted} strokeWidth={2} />
      ) : null}
    </>
  );

  const rowStyle = [
    styles.row,
    {
      minHeight: theme.minTouchTarget,
      paddingVertical: theme.space.md,
      gap: theme.space.xs,
    },
  ];
  // One composed label so a screen reader reads the row as a single item.
  const label = subtitle !== undefined ? `${title}, ${subtitle}` : title;

  if (!interactive) {
    return (
      <View accessible accessibilityLabel={label} style={rowStyle}>
        {content}
      </View>
    );
  }

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={rowStyle}
    >
      {content}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  body: {
    flex: 1,
  },
});
