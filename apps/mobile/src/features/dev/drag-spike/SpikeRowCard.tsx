import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/ui/components/Text';
import { useTheme } from '@/ui/theme';

import type { SpikeRow } from './mock';

type Props = { row: SpikeRow };

// Visual only: both spike options render the same card so the comparison is about the gesture layer.
export const SpikeRowCard = memo(function SpikeRowCard({ row }: Props) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.card,
        {
          height: row.height,
          backgroundColor: theme.color.surfaceRaised,
          borderColor: theme.color.border,
          borderRadius: theme.radius.md,
        },
      ]}
    >
      <Text variant="titleMedium">{row.label}</Text>
      <Text variant="bodySmall" tone="textMuted">
        {`${row.height} pt`}
      </Text>
    </View>
  );
});

const styles = StyleSheet.create({
  card: { borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16, justifyContent: 'center' },
});
