import { memo, useCallback, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, View, type ListRenderItemInfo } from 'react-native';
import * as Haptics from 'expo-haptics';
import ReorderableList, {
  reorderItems,
  useReorderableDrag,
  type ReorderableListReorderEvent,
} from 'react-native-reorderable-list';
import { scheduleOnRN } from 'react-native-worklets';

import { makeSpikeRows, type ReorderResult, type SpikeRow } from './mock';
import { SpikeRowCard } from './SpikeRowCard';

type Props = {
  onDrop: (result: ReorderResult) => void;
};

function hapticLight(): void {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
}

const DraggableRow = memo(function DraggableRow({ row }: { row: SpikeRow }) {
  const drag = useReorderableDrag();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={row.label}
      // 300 ms matches the UX spec; the library only starts the drag when `drag()` is called.
      delayLongPress={300}
      onLongPress={drag}
    >
      <SpikeRowCard row={row} />
    </Pressable>
  );
});

export function ReorderableListSpike({ onDrop }: Props) {
  const [data, setData] = useState<SpikeRow[]>(() => makeSpikeRows());
  const [refreshing, setRefreshing] = useState(false);
  // README: on Android the RefreshControl can fire while dragging near the top; disable it per drag.
  const [refreshEnabled, setRefreshEnabled] = useState(true);

  const onReorder = useCallback(
    ({ from, to }: ReorderableListReorderEvent) => {
      setData((prev) => reorderItems(prev, from, to));
      onDrop({ from, to });
    },
    [onDrop],
  );

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    setTimeout(() => setRefreshing(false), 1200);
  }, []);

  const renderItem = useCallback(
    ({ item }: ListRenderItemInfo<SpikeRow>) => <DraggableRow row={item} />,
    [],
  );

  return (
    <ReorderableList
      data={data}
      keyExtractor={(item) => item.id}
      renderItem={renderItem}
      onReorder={onReorder}
      onDragStart={() => {
        'worklet';
        scheduleOnRN(hapticLight);
        scheduleOnRN(setRefreshEnabled, false);
      }}
      onDragEnd={() => {
        'worklet';
        scheduleOnRN(hapticLight);
        scheduleOnRN(setRefreshEnabled, true);
      }}
      autoscrollThreshold={0.15}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} enabled={refreshEnabled} />
      }
      contentContainerStyle={styles.content}
      ItemSeparatorComponent={Separator}
    />
  );
}

function Separator() {
  return <View style={styles.sep} />;
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 96 },
  sep: { height: 8 },
});
