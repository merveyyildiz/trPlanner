import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { RefreshControl, StyleSheet, type ListRenderItemInfo } from 'react-native';
import * as Haptics from 'expo-haptics';
import ReorderableList, {
  reorderItems,
  useReorderableDrag,
  type ReorderableListReorderEvent,
} from 'react-native-reorderable-list';
import { scheduleOnRN } from 'react-native-worklets';
import { isOutOfOrder } from '@trplanner/shared';

import { Dialog, useTheme } from '@/ui';

import {
  buildRowViews,
  neighboursOf,
  outOfOrderMessage,
  type RowView,
  type TimelineMode,
} from '../timeline-model';
import type { DropNeighbours } from '../operations';
import type { ItineraryItem } from '../types';
import { TimelineRow, type RowAction } from './TimelineRow';

export type TimelineListProps = {
  /** Rows exactly as stored: ordered by sort_key. The list never sorts them (AGENTS rule 2). */
  items: readonly ItineraryItem[];
  mode: TimelineMode;
  dayTz: string;
  onOpen: (item: ItineraryItem) => void;
  /**
   * Writes one sort_key (one row, one outbox entry); `clearTime` removes the item's times in the
   * same write. Rejects when the write fails.
   */
  onReorder: (
    id: string,
    neighbours: DropNeighbours,
    options: { clearTime: boolean },
  ) => Promise<void>;
  /** Move to another day / ideas, edit, delete: owned by the screen. */
  onRowAction: (action: Exclude<RowAction, 'moveUp' | 'moveDown'>, item: ItineraryItem) => void;
  onReorderError: () => void;
  /** Called after a successful reorder so the screen can announce it ("3. sıraya taşındı"). */
  onReordered?: (item: ItineraryItem, position: number, total: number) => void;
  onRefresh?: () => void;
  header?: ReactElement | null;
  footer?: ReactElement | null;
  empty?: ReactElement | null;
};

type PendingPrompt = {
  item: ItineraryItem;
  neighbours: DropNeighbours;
  message: string;
};

function hapticLight(): void {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
}

type DraggableRowProps = {
  item: ItineraryItem;
  view: RowView;
  mode: TimelineMode;
  isFirst: boolean;
  isLast: boolean;
  onOpen: (item: ItineraryItem) => void;
  onAction: (action: RowAction, item: ItineraryItem) => void;
};

// The hook must live inside a list cell, hence a wrapper around the presentational row.
const DraggableRow = memo(function DraggableRow({
  item,
  view,
  mode,
  isFirst,
  isLast,
  onOpen,
  onAction,
}: DraggableRowProps) {
  const drag = useReorderableDrag();
  return (
    <TimelineRow
      item={item}
      view={view}
      mode={mode}
      isFirst={isFirst}
      isLast={isLast}
      onPress={onOpen}
      onLongPress={drag}
      onAction={onAction}
    />
  );
});

export function TimelineList({
  items,
  mode,
  dayTz,
  onOpen,
  onReorder,
  onRowAction,
  onReorderError,
  onReordered,
  onRefresh,
  header = null,
  footer = null,
  empty = null,
}: TimelineListProps) {
  const theme = useTheme();
  // Optimistic copy: the dropped row shows in its new slot at once; SQLite then confirms (items
  // change) or the write fails and we snap back to `items`.
  const [local, setLocal] = useState<readonly ItineraryItem[]>(items);
  useEffect(() => setLocal(items), [items]);

  const [prompt, setPrompt] = useState<PendingPrompt | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // README: on Android the RefreshControl can fire while dragging near the top; off per drag.
  const [refreshEnabled, setRefreshEnabled] = useState(true);

  const views = useMemo(() => {
    const list = buildRowViews(local, dayTz, mode);
    return new Map(local.map((item, index) => [item.id, list[index] as RowView]));
  }, [local, dayTz, mode]);

  const commit = useCallback(
    async (
      item: ItineraryItem,
      neighbours: DropNeighbours,
      next: readonly ItineraryItem[],
      clearTime: boolean,
    ) => {
      try {
        // Reorder and clear-time are one write, so a failure cannot leave half a drop behind.
        await onReorder(item.id, neighbours, { clearTime });
        const position = next.findIndex((row) => row.id === item.id) + 1;
        onReordered?.(item, position, next.length);
      } catch {
        setLocal(items);
        onReorderError();
      }
    },
    [onReorder, onReordered, onReorderError, items],
  );

  const applyMove = useCallback(
    (from: number, to: number) => {
      const moved = local[from];
      if (moved === undefined || from === to || to < 0 || to >= local.length) {
        return;
      }
      const next = reorderItems([...local], from, to);
      const neighbours = neighboursOf(next, moved.id);
      setLocal(next);
      // Only a TIMED item can contradict the clock; untimed rows go wherever the user drops them.
      if (mode === 'day' && moved.start_local !== null && isOutOfOrder(next, moved.id)) {
        setPrompt({ item: moved, neighbours, message: outOfOrderMessage(next, moved.id) });
        return;
      }
      void commit(moved, neighbours, next, false);
    },
    [local, mode, commit],
  );

  const resolvePrompt = useCallback(
    (choice: 'keep' | 'clear' | 'cancel') => {
      if (prompt === null) {
        return;
      }
      setPrompt(null);
      if (choice === 'cancel') {
        // Vazgeç: nothing was written, the row springs back.
        setLocal(items);
        return;
      }
      void commit(prompt.item, prompt.neighbours, local, choice === 'clear');
    },
    [prompt, items, local, commit],
  );

  // Latest-value refs keep the row callbacks stable so memoised rows do not re-render per drag.
  const localRef = useRef(local);
  localRef.current = local;
  const applyMoveRef = useRef(applyMove);
  applyMoveRef.current = applyMove;
  const onRowActionRef = useRef(onRowAction);
  onRowActionRef.current = onRowAction;

  const onAction = useCallback((action: RowAction, item: ItineraryItem) => {
    if (action === 'moveUp' || action === 'moveDown') {
      const from = localRef.current.findIndex((row) => row.id === item.id);
      applyMoveRef.current(from, action === 'moveUp' ? from - 1 : from + 1);
      return;
    }
    onRowActionRef.current(action, item);
  }, []);

  const onReorderEvent = useCallback(
    ({ from, to }: ReorderableListReorderEvent) => applyMoveRef.current(from, to),
    [],
  );

  const renderItem = useCallback(
    ({ item, index }: ListRenderItemInfo<ItineraryItem>) => (
      <DraggableRow
        item={item}
        view={views.get(item.id) as RowView}
        mode={mode}
        isFirst={index === 0}
        isLast={index === localRef.current.length - 1}
        onOpen={onOpen}
        onAction={onAction}
      />
    ),
    [views, mode, onOpen, onAction],
  );

  return (
    <>
      <ReorderableList
        data={local as ItineraryItem[]}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        onReorder={onReorderEvent}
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
        ListHeaderComponent={header ?? undefined}
        ListFooterComponent={footer ?? undefined}
        ListEmptyComponent={empty ?? undefined}
        refreshControl={
          onRefresh === undefined ? undefined : (
            <RefreshControl
              refreshing={refreshing}
              enabled={refreshEnabled}
              onRefresh={() => {
                setRefreshing(true);
                onRefresh();
                // Sync runs in the background; the spinner is only a "request received" cue.
                setTimeout(() => setRefreshing(false), 800);
              }}
            />
          )
        }
        contentContainerStyle={[styles.content, { paddingHorizontal: theme.space.lg }]}
        style={styles.list}
      />
      <Dialog
        visible={prompt !== null}
        title="Saat sırası bozuluyor"
        message={prompt?.message}
        onRequestClose={() => resolvePrompt('cancel')}
        actions={[
          { label: 'Saati koru', tone: 'primary', onPress: () => resolvePrompt('keep') },
          { label: 'Saati temizle', onPress: () => resolvePrompt('clear') },
          { label: 'Vazgeç', onPress: () => resolvePrompt('cancel') },
        ]}
      />
    </>
  );
}

const styles = StyleSheet.create({
  list: { flex: 1 },
  content: { paddingBottom: 120 },
});
