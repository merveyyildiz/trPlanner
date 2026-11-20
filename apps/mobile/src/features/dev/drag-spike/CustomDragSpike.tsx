import { useCallback, useMemo, useState } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  measure,
  scrollTo,
  useAnimatedProps,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useDerivedValue,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  withSpring,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { makeSpikeRows, type ReorderResult, type SpikeRow } from './mock';
import { SpikeRowCard } from './SpikeRowCard';

// Option C: everything per-frame runs on the UI thread. JS only hears about haptics and the final
// (from, to). Heights are known up front here; the real timeline would feed them from onLayout.
const GAP = 8;
const EDGE = 64;
const MAX_STEP = 14;
const SPRING = { damping: 20, stiffness: 220 } as const;

type DragState = {
  heights: number[];
  order: SharedValue<number[]>; // original row indices in current display order
  tops: SharedValue<number[]>; // top offset of each original row, indexed by original index
  dragIdx: SharedValue<number>; // original index being dragged, -1 when idle
  dragTop: SharedValue<number>;
  startTop: SharedValue<number>;
  startScroll: SharedValue<number>;
  startPos: SharedValue<number>;
  transY: SharedValue<number>;
  pointerY: SharedValue<number>; // pointer Y inside the viewport
  scrollY: SharedValue<number>;
  viewH: SharedValue<number>;
  maxScroll: number;
};

function hapticLight(): void {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
}
function hapticSelect(): void {
  void Haptics.selectionAsync();
}

function layoutTops(order: number[], heights: number[]): number[] {
  'worklet';
  const tops: number[] = new Array<number>(order.length).fill(0);
  let y = 0;
  for (const idx of order) {
    tops[idx] = y;
    y += (heights[idx] ?? 0) + GAP;
  }
  return tops;
}

// Recomputes the drag position from finger + scroll movement and swaps neighbours when the
// dragged card's centre crosses a neighbour's centre.
function syncDrag(s: DragState): void {
  'worklet';
  const idx = s.dragIdx.value;
  if (idx < 0) return;
  s.dragTop.value = s.startTop.value + s.transY.value + (s.scrollY.value - s.startScroll.value);
  const h = s.heights[idx] ?? 0;
  const center = s.dragTop.value + h / 2;

  let y = 0;
  let target = 0;
  for (const other of s.order.value) {
    if (other === idx) continue;
    const oh = s.heights[other] ?? 0;
    if (y + oh / 2 < center) target += 1;
    y += oh + GAP;
  }
  const current = s.order.value.indexOf(idx);
  if (target !== current) {
    const next = s.order.value.filter((v) => v !== idx);
    next.splice(target, 0, idx);
    s.order.value = next;
    s.tops.value = layoutTops(next, s.heights);
    scheduleOnRN(hapticSelect);
  }
}

type RowProps = {
  idx: number;
  row: SpikeRow;
  state: DragState;
  scrollRef: ReturnType<typeof useAnimatedRef<Animated.ScrollView>>;
  reduceMotion: boolean;
  onDrop: (result: ReorderResult) => void;
};

function DragRow({ idx, row, state, scrollRef, reduceMotion, onDrop }: RowProps) {
  const y = useDerivedValue(() =>
    state.dragIdx.value === idx
      ? state.dragTop.value
      : withSpring(state.tops.value[idx] ?? 0, SPRING),
  );

  const pan = usePanGesture({
    // Activates only after a 300 ms hold, so a normal swipe still scrolls the list.
    activateAfterLongPress: 300,
    onActivate: (e) => {
      'worklet';
      const m = measure(scrollRef);
      state.viewH.value = m ? m.height : 0;
      state.startTop.value = state.tops.value[idx] ?? 0;
      state.startScroll.value = state.scrollY.value;
      state.startPos.value = state.order.value.indexOf(idx);
      state.transY.value = e.translationY;
      state.pointerY.value = m ? e.absoluteY - m.pageY : 0;
      state.dragIdx.value = idx;
      state.dragTop.value = state.startTop.value;
      scheduleOnRN(hapticLight);
    },
    onUpdate: (e) => {
      'worklet';
      const m = measure(scrollRef);
      state.transY.value = e.translationY;
      state.pointerY.value = m ? e.absoluteY - m.pageY : state.pointerY.value;
      syncDrag(state);
    },
    onDeactivate: (e) => {
      'worklet';
      if (state.dragIdx.value !== idx) return;
      const to = state.order.value.indexOf(idx);
      const from = state.startPos.value;
      state.dragIdx.value = -1;
      scheduleOnRN(hapticLight);
      if (!e.canceled && from !== to) {
        scheduleOnRN(onDrop, { from, to });
      }
    },
  });

  const style = useAnimatedStyle(() => {
    const dragging = state.dragIdx.value === idx;
    return {
      transform: [{ translateY: y.value }, { scale: dragging && !reduceMotion ? 1.03 : 1 }],
      zIndex: dragging ? 10 : 0,
      opacity: dragging && reduceMotion ? 0.9 : 1,
    };
  });

  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        accessibilityRole="button"
        accessibilityLabel={row.label}
        style={[styles.row, { height: row.height }, style]}
      >
        <SpikeRowCard row={row} />
      </Animated.View>
    </GestureDetector>
  );
}

type Props = { onDrop: (result: ReorderResult) => void };

export function CustomDragSpike({ onDrop }: Props) {
  const rows = useMemo(() => makeSpikeRows(), []);
  const heights = useMemo(() => rows.map((r) => r.height), [rows]);
  const totalHeight = useMemo(
    () => heights.reduce((a, b) => a + b, 0) + GAP * (heights.length - 1),
    [heights],
  );
  const reduceMotion = useReducedMotion();
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const [refreshing, setRefreshing] = useState(false);

  const initialOrder = useMemo(() => rows.map((_, i) => i), [rows]);
  const order = useSharedValue<number[]>(initialOrder);
  const tops = useSharedValue<number[]>(layoutTops(initialOrder, heights));
  const dragIdx = useSharedValue(-1);
  const dragTop = useSharedValue(0);
  const startTop = useSharedValue(0);
  const startScroll = useSharedValue(0);
  const startPos = useSharedValue(0);
  const transY = useSharedValue(0);
  const pointerY = useSharedValue(0);
  const scrollY = useSharedValue(0);
  const viewH = useSharedValue(0);

  // Content height = rows + 16 pt top padding + 96 pt bottom padding (see styles.content).
  const state: DragState = {
    heights,
    order,
    tops,
    dragIdx,
    dragTop,
    startTop,
    startScroll,
    startPos,
    transY,
    pointerY,
    scrollY,
    viewH,
    maxScroll: totalHeight + 112,
  };

  const onScroll = useAnimatedScrollHandler((e) => {
    scrollY.value = e.contentOffset.y;
  });

  // Auto-scroll runs every frame on the UI thread: speed grows with how deep the finger is inside
  // the 64 pt edge zone; the drag position is re-synced because scrolling moves the content.
  useFrameCallback(() => {
    if (dragIdx.value < 0 || viewH.value === 0) return;
    let step = 0;
    if (pointerY.value < EDGE) {
      step = -MAX_STEP * Math.min(1, (EDGE - pointerY.value) / EDGE);
    } else if (pointerY.value > viewH.value - EDGE) {
      step = MAX_STEP * Math.min(1, (pointerY.value - (viewH.value - EDGE)) / EDGE);
    }
    if (step === 0) return;
    const next = Math.max(0, Math.min(state.maxScroll - viewH.value, scrollY.value + step));
    if (next === scrollY.value) return;
    scrollY.value = next;
    scrollTo(scrollRef, 0, next, false);
    syncDrag(state);
  });

  // Freeze native scrolling while a card is lifted so the two gestures cannot fight.
  const animatedProps = useAnimatedProps(() => ({ scrollEnabled: dragIdx.value < 0 }));

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    setTimeout(() => setRefreshing(false), 1200);
  }, []);

  return (
    <Animated.ScrollView
      ref={scrollRef}
      onScroll={onScroll}
      scrollEventThrottle={16}
      animatedProps={animatedProps}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={styles.content}
    >
      <View style={{ height: totalHeight }}>
        {rows.map((row, idx) => (
          <DragRow
            key={row.id}
            idx={idx}
            row={row}
            state={state}
            scrollRef={scrollRef}
            reduceMotion={reduceMotion}
            onDrop={onDrop}
          />
        ))}
      </View>
    </Animated.ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 96 },
  row: { position: 'absolute', left: 0, right: 0, top: 0 },
});
