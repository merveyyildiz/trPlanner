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

import {
  buildTransportRowModel,
  type TransportRowModel,
} from '@/features/transport/transport-model';
import type { MealDetail } from '@/features/meals/types';
import type { TransportDetail } from '@/features/transport/types';
import type { ReminderBell } from '@/features/reminders/components/ReminderBellIcon';
import { activeReminderKey } from '@/features/reminders/types';
import { Dialog, useTheme } from '@/ui';

import {
  storedItemsOf,
  storedNeighboursOf,
  type DayRow,
  type DerivedRow as DerivedRowData,
} from '../day-timeline';
import {
  buildRowViews,
  outOfOrderMessage,
  type RowView,
  type TimelineMode,
} from '../timeline-model';
import type { DropNeighbours } from '../operations';
import type { ItineraryItem } from '../types';
import { DerivedTimelineRow, type DerivedExtras } from './DerivedRow';
import { TimelineRow, type RowAction } from './TimelineRow';

export type TimelineListProps = {
  /**
   * The day's rows: the user's stored items exactly as stored (sort_key order, never sorted here,
   * AGENTS rule 2) with derived rows (arrivals, check-in/out) interleaved. Derived rows cannot be
   * dragged, are skipped by move up/down and never take part in neighbour calculation.
   */
  rows: readonly DayRow[];
  /** Transport details by item id, to render transport rows. */
  transportByItemId?: Readonly<Record<string, TransportDetail>>;
  /** Meal details by item id, to show meal type and party size on meal rows. */
  mealByItemId?: Readonly<Record<string, MealDetail>>;
  /** Extra text for derived rows (booking code, address), keyed by the derived row id. */
  derivedExtras?: Readonly<Record<string, DerivedExtras>>;
  mode: TimelineMode;
  dayTz: string;
  /** Keys (`activeReminderKey`) of the rows with an active reminder: they show a bell. */
  activeReminderKeys?: ReadonlySet<string>;
  /** Notifications are off on this device (denied, or declined): the bell shows a slash. */
  notificationsOff?: boolean;
  onOpen: (item: ItineraryItem) => void;
  onOpenDerived?: (row: DerivedRowData) => void;
  /**
   * Writes one sort_key (one row, one outbox entry); `clearTime` removes the item's times in the
   * same write. Rejects when the write fails.
   */
  onReorder: (
    id: string,
    neighbours: DropNeighbours,
    options: { clearTime: boolean },
  ) => Promise<void>;
  /** Move to another day / ideas, edit, delete, copy: owned by the screen. */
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

const rowKey = (row: DayRow): string => (row.kind === 'stored' ? row.item.id : row.row.rowId);

type DraggableRowProps = {
  item: ItineraryItem;
  view: RowView;
  transport: TransportRowModel | null;
  meal: MealDetail | null;
  mode: TimelineMode;
  isFirst: boolean;
  isLast: boolean;
  reminderBell: ReminderBell;
  onOpen: (item: ItineraryItem) => void;
  onAction: (action: RowAction, item: ItineraryItem) => void;
};

// The hook must live inside a list cell, hence a wrapper around the presentational row.
const DraggableRow = memo(function DraggableRow({
  item,
  view,
  transport,
  meal,
  mode,
  isFirst,
  isLast,
  reminderBell,
  onOpen,
  onAction,
}: DraggableRowProps) {
  const drag = useReorderableDrag();
  return (
    <TimelineRow
      item={item}
      view={view}
      transport={transport}
      meal={meal}
      mode={mode}
      isFirst={isFirst}
      isLast={isLast}
      reminderBell={reminderBell}
      onPress={onOpen}
      onLongPress={drag}
      onAction={onAction}
    />
  );
});

export function TimelineList({
  rows,
  transportByItemId,
  mealByItemId,
  derivedExtras,
  mode,
  dayTz,
  activeReminderKeys,
  notificationsOff = false,
  onOpen,
  onOpenDerived,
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
  // Optimistic copy: the dropped row shows in its new slot at once; SQLite then confirms (rows
  // change) or the write fails and we snap back to `rows`.
  const [local, setLocal] = useState<readonly DayRow[]>(rows);
  useEffect(() => setLocal(rows), [rows]);

  const [prompt, setPrompt] = useState<PendingPrompt | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // README: on Android the RefreshControl can fire while dragging near the top; off per drag.
  const [refreshEnabled, setRefreshEnabled] = useState(true);

  // Overlaps, gaps and out-of-order are judged among the stored items only: derived rows are
  // context, not part of the user's plan order.
  const stored = useMemo(() => storedItemsOf(local), [local]);
  const views = useMemo(() => {
    const list = buildRowViews(stored, dayTz, mode);
    return new Map(stored.map((item, index) => [item.id, list[index] as RowView]));
  }, [stored, dayTz, mode]);
  const transportModels = useMemo(() => {
    const map = new Map<string, TransportRowModel>();
    for (const item of stored) {
      const detail = transportByItemId?.[item.id];
      if (item.kind === 'transport' && detail !== undefined) {
        map.set(item.id, buildTransportRowModel(item, detail, dayTz));
      }
    }
    return map;
  }, [stored, transportByItemId, dayTz]);
  const firstId = stored[0]?.id ?? null;
  const lastId = stored[stored.length - 1]?.id ?? null;

  const commit = useCallback(
    async (
      item: ItineraryItem,
      neighbours: DropNeighbours,
      next: readonly DayRow[],
      clearTime: boolean,
    ) => {
      try {
        // Reorder and clear-time are one write, so a failure cannot leave half a drop behind.
        await onReorder(item.id, neighbours, { clearTime });
        const order = storedItemsOf(next);
        onReordered?.(item, order.findIndex((row) => row.id === item.id) + 1, order.length);
      } catch {
        setLocal(rows);
        onReorderError();
      }
    },
    [onReorder, onReordered, onReorderError, rows],
  );

  const applyMove = useCallback(
    (from: number, to: number) => {
      const row = local[from];
      if (
        row === undefined ||
        row.kind !== 'stored' ||
        from === to ||
        to < 0 ||
        to >= local.length
      ) {
        // A derived row is never the one being moved; the list snaps back.
        setLocal(rows);
        return;
      }
      const moved = row.item;
      const next = reorderItems([...local], from, to);
      const before = storedItemsOf(local).map((item) => item.id);
      const after = storedItemsOf(next).map((item) => item.id);
      if (before.join() === after.join()) {
        // Dropped on the far side of a derived row only: the stored order did not change, so
        // nothing is written (the derived row re-places itself from its own time).
        setLocal(rows);
        return;
      }
      const neighbours = storedNeighboursOf(next, moved.id);
      setLocal(next);
      // Only a TIMED item can contradict the clock; untimed rows go wherever the user drops them.
      const nextStored = storedItemsOf(next);
      if (mode === 'day' && moved.start_local !== null && isOutOfOrder(nextStored, moved.id)) {
        setPrompt({
          item: moved,
          neighbours,
          message: outOfOrderMessage(nextStored, moved.id),
        });
        return;
      }
      void commit(moved, neighbours, next, false);
    },
    [local, rows, mode, commit],
  );

  const resolvePrompt = useCallback(
    (choice: 'keep' | 'clear' | 'cancel') => {
      if (prompt === null) {
        return;
      }
      setPrompt(null);
      if (choice === 'cancel') {
        // Vazgeç: nothing was written, the row springs back.
        setLocal(rows);
        return;
      }
      void commit(prompt.item, prompt.neighbours, local, choice === 'clear');
    },
    [prompt, rows, local, commit],
  );

  // Latest-value refs keep the row callbacks stable so memoised rows do not re-render per drag.
  const localRef = useRef(local);
  localRef.current = local;
  const applyMoveRef = useRef(applyMove);
  applyMoveRef.current = applyMove;
  const onRowActionRef = useRef(onRowAction);
  onRowActionRef.current = onRowAction;
  const onOpenDerivedRef = useRef(onOpenDerived);
  onOpenDerivedRef.current = onOpenDerived;

  const onAction = useCallback((action: RowAction, item: ItineraryItem) => {
    if (action === 'moveUp' || action === 'moveDown') {
      const list = localRef.current;
      const from = list.findIndex((row) => row.kind === 'stored' && row.item.id === item.id);
      // Up/down hop over derived rows: the target is the next STORED row in that direction.
      const step = action === 'moveUp' ? -1 : 1;
      let to = from + step;
      while (to >= 0 && to < list.length && list[to]?.kind === 'derived') {
        to += step;
      }
      applyMoveRef.current(from, to);
      return;
    }
    onRowActionRef.current(action, item);
  }, []);

  const onReorderEvent = useCallback(
    ({ from, to }: ReorderableListReorderEvent) => applyMoveRef.current(from, to),
    [],
  );

  const handleDerived = useCallback((row: DerivedRowData) => onOpenDerivedRef.current?.(row), []);

  const renderItem = useCallback(
    ({ item: entry }: ListRenderItemInfo<DayRow>) => {
      const bellOf = (key: string): ReminderBell =>
        activeReminderKeys?.has(key) === true ? (notificationsOff ? 'off' : 'on') : null;
      if (entry.kind === 'derived') {
        const derived = entry.row;
        return (
          <DerivedTimelineRow
            row={derived}
            extras={derivedExtras?.[derived.rowId]}
            onPress={handleDerived}
            reminderBell={
              derived.kind === 'check_in' || derived.kind === 'check_out'
                ? bellOf(activeReminderKey('stay', derived.stayId, derived.kind))
                : null
            }
          />
        );
      }
      const { item } = entry;
      return (
        <DraggableRow
          item={item}
          view={views.get(item.id) as RowView}
          transport={transportModels.get(item.id) ?? null}
          meal={mealByItemId?.[item.id] ?? null}
          mode={mode}
          isFirst={item.id === firstId}
          isLast={item.id === lastId}
          reminderBell={bellOf(activeReminderKey('item', item.id, 'start'))}
          onOpen={onOpen}
          onAction={onAction}
        />
      );
    },
    [
      views,
      transportModels,
      mealByItemId,
      derivedExtras,
      mode,
      firstId,
      lastId,
      activeReminderKeys,
      notificationsOff,
      onOpen,
      onAction,
      handleDerived,
    ],
  );

  return (
    <>
      <ReorderableList
        data={local as DayRow[]}
        keyExtractor={rowKey}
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
