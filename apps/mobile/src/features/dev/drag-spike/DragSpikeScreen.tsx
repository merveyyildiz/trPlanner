import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/ui/components/Text';
import { useTheme } from '@/ui/theme';

import { CustomDragSpike } from './CustomDragSpike';
import type { ReorderResult } from './mock';
import { ReorderableListSpike } from './ReorderableListSpike';
import { SpikeOverlay } from './SpikeOverlay';

type Option = 'A' | 'C';

const OPTIONS: { key: Option; label: string }[] = [
  { key: 'A', label: 'A: reorderable-list' },
  { key: 'C', label: 'C: custom GH3 + Reanimated' },
];

// Throwaway (ADR 0011): deleted once the drag library decision is recorded.
export function DragSpikeScreen() {
  const theme = useTheme();
  const [option, setOption] = useState<Option>('A');
  const [drops, setDrops] = useState(0);
  const [last, setLast] = useState<ReorderResult | null>(null);

  const onDrop = useCallback((result: ReorderResult) => {
    setDrops((n) => n + 1);
    setLast(result);
  }, []);

  return (
    <View style={[styles.fill, { backgroundColor: theme.color.bg }]}>
      <View style={[styles.tabs, { padding: theme.space.lg, gap: theme.space.sm }]}>
        {OPTIONS.map((o) => {
          const selected = o.key === option;
          return (
            <Pressable
              key={o.key}
              accessibilityRole="tab"
              accessibilityLabel={o.label}
              accessibilityState={{ selected }}
              onPress={() => setOption(o.key)}
              style={[
                styles.tab,
                {
                  minHeight: theme.minTouchTarget,
                  borderRadius: theme.radius.md,
                  backgroundColor: selected ? theme.color.accent : theme.color.surface,
                },
              ]}
            >
              <Text
                variant="labelLarge"
                style={{ color: selected ? theme.color.accentText : theme.color.text }}
              >
                {o.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.fill}>
        {/* key resets list state when switching option */}
        {option === 'A' ? (
          <ReorderableListSpike key="A" onDrop={onDrop} />
        ) : (
          <CustomDragSpike key="C" onDrop={onDrop} />
        )}
      </View>
      <SpikeOverlay drops={drops} last={last} />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  tabs: { flexDirection: 'row' },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
});
