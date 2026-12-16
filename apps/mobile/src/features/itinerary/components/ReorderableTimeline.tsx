import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import {
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  measure,
  scrollTo,
  useAnimatedProps,
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  withSpring,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import {
  autoScrollStep,
  identityOrder,
  layoutTops,
  moveInOrder,
  targetPosition,
} from '../reorder-math';

// Drag-to-reorder list for the day timeline (ADR 0011, option C: Gesture Handler 3 + Reanimated 4).
// Rows stay in normal flow; while one is lifted every other row is only translated by a spring, so
// variable heights and header/footer need no absolute positioning. Everything per frame runs on the
// UI thread; JS hears about haptics and the final (from, to) only. The list never reorders its own
// data: it reports the drop and the owner re-renders with the new order.

const EDGE = 64;
const MAX_STEP = 14;
const LONG_PRESS_MS = 300;
const SPRING = { damping: 20, stiffness: 220 } as const;

type DragState = {
  heights: SharedValue<number[]>;
  order: SharedValue<number[]>; // original row indices in current display order
  origTops: SharedValue<number[]>; // resting top of each row, by original index
  tops: SharedValue<number[]>; // top of each row in the current display order, by original index
  generation: SharedValue<number>; // bumped when the data changed: rows then jump instead of spring
  dragIdx: SharedValue<number>; // original index being dragged, -1 when idle
  dragTop: SharedValue<number>;
  startTop: SharedValue<number>;
  startScroll: SharedValue<number>;
  startPos: SharedValue<number>;
  transY: SharedValue<number>;
  pointerY: SharedValue<number>; // pointer Y inside the viewport
  scrollY: SharedValue<number>;
  viewH: SharedValue<number>;
  contentH: SharedValue<number>;
};

function hapticLight(): void {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
}

function hapticSelect(): void {
  void Haptics.selectionAsync();
}

// Recomputes the lifted row's position from finger + scroll movement and re-orders the others.
function syncDrag(s: DragState): void {
  'worklet';
  const idx = s.dragIdx.value;
  if (idx < 0) {
    return;
  }
  s.dragTop.value = s.startTop.value + s.transY.value + (s.scrollY.value - s.startScroll.value);
  const target = targetPosition(s.order.value, s.heights.value, idx, s.dragTop.value);
  if (target !== s.order.value.indexOf(idx)) {
    const next = moveInOrder(s.order.value, idx, target);
    s.order.value = next;
    s.tops.value = layoutTops(next, s.heights.value);
    scheduleOnRN(hapticSelect);
  }
}

type RowProps = {
  idx: number;
  itemKey: string;
  draggable: boolean;
  state: DragState;
  scrollRef: ReturnType<typeof useAnimatedRef<Animated.ScrollView>>;
  reduceMotion: boolean;
  onRowLayout: (key: string, height: number) => void;
  onDrop: (from: number, to: number) => void;
  onActiveChange: (active: boolean) => void;
  children: ReactNode;
};

const ReorderRow = memo(function ReorderRow({
  idx,
  itemKey,
  draggable,
  state,
  scrollRef,
  reduceMotion,
  onRowLayout,
  onDrop,
  onActiveChange,
  children,
}: RowProps) {
  // Offset from the row's resting slot. Followed live for the lifted row, sprung for the others.
  const y = useSharedValue(0);
  useAnimatedReaction(
    () => {
      const dragging = state.dragIdx.value === idx;
      const rest = state.origTops.value[idx] ?? 0;
      const slot = (dragging ? state.dragTop.value : (state.tops.value[idx] ?? 0)) - rest;
      return { slot, dragging, generation: state.generation.value };
    },
    (current, previous) => {
      if (current.dragging || previous === null || current.generation !== previous.generation) {
        y.value = current.slot;
        return;
      }
      if (previous.dragging) {
        y.value = previous.slot;
      }
      y.value = withSpring(current.slot, SPRING);
    },
  );

  const pan = usePanGesture({
    enabled: draggable,
    // Activates only after a hold, so a normal swipe still scrolls the list.
    activateAfterLongPress: LONG_PRESS_MS,
    onActivate: (e) => {
      'worklet';
      const m = measure(scrollRef);
      state.viewH.value = m ? m.height : state.viewH.value;
      state.startTop.value = state.tops.value[idx] ?? 0;
      state.startScroll.value = state.scrollY.value;
      state.startPos.value = state.order.value.indexOf(idx);
      state.transY.value = e.translationY;
      state.pointerY.value = m ? e.absoluteY - m.pageY : 0;
      state.dragIdx.value = idx;
      state.dragTop.value = state.startTop.value;
      scheduleOnRN(hapticLight);
      scheduleOnRN(onActiveChange, true);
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
      if (state.dragIdx.value !== idx) {
        return;
      }
      const to = state.order.value.indexOf(idx);
      const from = state.startPos.value;
      state.dragIdx.value = -1;
      scheduleOnRN(hapticLight);
      scheduleOnRN(onActiveChange, false);
      if (e.canceled || from === to) {
        state.order.value = identityOrder(state.heights.value.length);
        state.tops.value = state.origTops.value;
        return;
      }
      scheduleOnRN(onDrop, from, to);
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
        style={style}
        onLayout={(event: LayoutChangeEvent) =>
          onRowLayout(itemKey, event.nativeEvent.layout.height)
        }
      >
        {children}
      </Animated.View>
    </GestureDetector>
  );
});

export type ReorderableTimelineProps<T> = {
  data: readonly T[];
  keyOf: (item: T) => string;
  /** Rows that cannot be lifted (derived rows) still take part in the layout. */
  canDrag: (item: T) => boolean;
  renderItem: (item: T, index: number) => ReactElement;
  /** A finished drag: the row at `from` was dropped at `to`. The owner re-renders `data`. */
  onReorder: (from: number, to: number) => void;
  /** True from the lift until the drop: the owner turns pull-to-refresh off meanwhile. */
  onDragActiveChange?: (active: boolean) => void;
  header?: ReactElement | null;
  footer?: ReactElement | null;
  empty?: ReactElement | null;
  refreshControl?: ReactElement;
  contentContainerStyle?: StyleProp<ViewStyle>;
};

export function ReorderableTimeline<T>({
  data,
  keyOf,
  canDrag,
  renderItem,
  onReorder,
  onDragActiveChange,
  header = null,
  footer = null,
  empty = null,
  refreshControl,
  contentContainerStyle,
}: ReorderableTimelineProps<T>) {
  const reduceMotion = useReducedMotion();
  const scrollRef = useAnimatedRef<Animated.ScrollView>();

  const heights = useSharedValue<number[]>([]);
  const order = useSharedValue<number[]>([]);
  const origTops = useSharedValue<number[]>([]);
  const tops = useSharedValue<number[]>([]);
  const generation = useSharedValue(0);
  const dragIdx = useSharedValue(-1);
  const dragTop = useSharedValue(0);
  const startTop = useSharedValue(0);
  const startScroll = useSharedValue(0);
  const startPos = useSharedValue(0);
  const transY = useSharedValue(0);
  const pointerY = useSharedValue(0);
  const scrollY = useSharedValue(0);
  const viewH = useSharedValue(0);
  const contentH = useSharedValue(0);
  const state = useMemo<DragState>(
    () => ({
      heights,
      order,
      origTops,
      tops,
      generation,
      dragIdx,
      dragTop,
      startTop,
      startScroll,
      startPos,
      transY,
      pointerY,
      scrollY,
      viewH,
      contentH,
    }),
    // Shared values are stable for the component's lifetime.
    [],
  );

  const keys = useMemo(() => data.map(keyOf), [data, keyOf]);
  const signature = keys.join('\u0000');
  const keysRef = useRef(keys);
  keysRef.current = keys;
  const heightByKey = useRef(new Map<string, number>());
  const [nonce, setNonce] = useState(0);
  const lastSignature = useRef<string | null>(null);
  const publishQueued = useRef(false);

  // Hands the measured heights and the resting layout to the UI thread. `dataChanged` makes every
  // row jump to its new slot instead of springing from where the old order had left it.
  const publish = useCallback(
    (dataChanged: boolean) => {
      const measured = keysRef.current.map((key) => heightByKey.current.get(key) ?? 0);
      scheduleOnUI(() => {
        'worklet';
        if (state.dragIdx.value >= 0 && !dataChanged) {
          return;
        }
        const identity = identityOrder(measured.length);
        const resting = layoutTops(identity, measured);
        state.dragIdx.value = -1;
        state.heights.value = measured;
        state.order.value = identity;
        state.origTops.value = resting;
        state.tops.value = resting;
        if (dataChanged) {
          state.generation.value += 1;
        }
      });
    },
    [state],
  );

  useLayoutEffect(() => {
    const dataChanged = lastSignature.current !== signature;
    lastSignature.current = signature;
    publish(dataChanged);
  }, [signature, nonce, publish]);

  const onRowLayout = useCallback(
    (key: string, height: number) => {
      if (heightByKey.current.get(key) === height) {
        return;
      }
      heightByKey.current.set(key, height);
      if (publishQueued.current) {
        return;
      }
      publishQueued.current = true;
      // One publish for the rows that lay out in the same pass.
      void Promise.resolve().then(() => {
        publishQueued.current = false;
        publish(false);
      });
    },
    [publish],
  );

  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;
  const onActiveRef = useRef(onDragActiveChange);
  onActiveRef.current = onDragActiveChange;

  const handleDrop = useCallback((from: number, to: number) => {
    onReorderRef.current(from, to);
    // If the owner kept the old order (write failed, snap back) the rows must spring home.
    setNonce((value) => value + 1);
  }, []);
  const handleActive = useCallback((active: boolean) => onActiveRef.current?.(active), []);

  useEffect(() => {
    const live = new Set(keys);
    for (const key of heightByKey.current.keys()) {
      if (!live.has(key)) {
        heightByKey.current.delete(key);
      }
    }
  }, [keys]);

  const onScroll = useAnimatedScrollHandler((e) => {
    scrollY.value = e.contentOffset.y;
  });

  // Auto-scroll runs every frame on the UI thread; the lifted row is re-synced because scrolling
  // moves the content under the finger.
  useFrameCallback(() => {
    if (dragIdx.value < 0 || viewH.value === 0) {
      return;
    }
    const step = autoScrollStep(pointerY.value, viewH.value, EDGE, MAX_STEP);
    if (step === 0) {
      return;
    }
    const max = Math.max(0, contentH.value - viewH.value);
    const next = Math.max(0, Math.min(max, scrollY.value + step));
    if (next === scrollY.value) {
      return;
    }
    scrollY.value = next;
    scrollTo(scrollRef, 0, next, false);
    syncDrag(state);
  });

  // Native scrolling is frozen while a row is lifted so the two gestures cannot fight.
  const animatedProps = useAnimatedProps(() => ({ scrollEnabled: dragIdx.value < 0 }));

  return (
    <Animated.ScrollView
      ref={scrollRef}
      onScroll={onScroll}
      scrollEventThrottle={16}
      animatedProps={animatedProps}
      refreshControl={refreshControl}
      onLayout={(event: LayoutChangeEvent) => {
        viewH.value = event.nativeEvent.layout.height;
      }}
      onContentSizeChange={(_width: number, height: number) => {
        contentH.value = height;
      }}
      contentContainerStyle={contentContainerStyle}
      style={styles.list}
    >
      {header}
      {data.length === 0 ? (
        empty
      ) : (
        <View>
          {data.map((item, index) => (
            <ReorderRow
              key={keys[index]}
              idx={index}
              itemKey={keys[index] as string}
              draggable={canDrag(item)}
              state={state}
              scrollRef={scrollRef}
              reduceMotion={reduceMotion}
              onRowLayout={onRowLayout}
              onDrop={handleDrop}
              onActiveChange={handleActive}
            >
              {renderItem(item, index)}
            </ReorderRow>
          ))}
        </View>
      )}
      {footer}
    </Animated.ScrollView>
  );
}

const styles = StyleSheet.create({
  list: { flex: 1 },
});
