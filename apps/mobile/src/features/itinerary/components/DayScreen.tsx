import { useCallback, useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { CalendarOff, CalendarDays, Lightbulb, Plus } from 'lucide-react-native';
import { isOutOfOrder } from '@trplanner/shared';

import { useDb } from '@/features/data/DatabaseProvider';
import { SyncIndicator } from '@/features/sync/SyncIndicator';
import { useSync } from '@/features/sync/SyncProvider';
import { useTripDetail } from '@/features/trips/use-trips';
import {
  Dialog,
  EmptyState,
  ErrorState,
  PageHeader,
  PressableScale,
  Skeleton,
  Text,
  useTheme,
  useToast,
} from '@/ui';

import { costTotals, itemCountLabel } from '../item-format';
import { formBaseDate } from '../item-form';
import { moveItemWithUndo } from '../move-actions';
import {
  createItem,
  deleteItem,
  placeItemByTime,
  reorderItem,
  updateItem,
  type DropNeighbours,
  type UpdateItemInput,
} from '../operations';
import { getItemsByDayId } from '../repository';
import { neighboursOf, zoneLine } from '../timeline-model';
import type { ItineraryItem } from '../types';
import { useDayItems, useIdeas, useItemCounts } from '../use-items';
import { DayHeader, DayStrip, DaySummary, IdeasHeader } from './DayChrome';
import { DayPickerSheet, type MoveTarget } from './DayPickerSheet';
import { ItemDetailSheet } from './ItemDetailSheet';
import { ItemFormModal } from './ItemFormModal';
import { TimelineList } from './TimelineList';
import type { RowAction } from './TimelineRow';

type FormState = { item: ItineraryItem | null } | null;

export type DayScreenProps = {
  tripId: string;
  /** null shows Fikirler (the trip's ideas) with the same list and row components. */
  dayId: string | null;
};

export function DayScreen({ tripId, dayId }: DayScreenProps) {
  const theme = useTheme();
  const router = useRouter();
  const db = useDb();
  const toast = useToast();
  const { triggerSync } = useSync();
  const mode = dayId === null ? 'ideas' : 'day';

  const trip = useTripDetail(tripId);
  const dayItems = useDayItems(dayId ?? '');
  const ideas = useIdeas(tripId);
  const counts = useItemCounts(tripId);
  const list = mode === 'ideas' ? ideas : dayItems;

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(null);
  const [pickerFor, setPickerFor] = useState<ItineraryItem | null>(null);
  const [deleteFor, setDeleteFor] = useState<ItineraryItem | null>(null);

  const currentDay = useMemo(
    () => trip.days.find((day) => day.id === dayId) ?? null,
    [trip.days, dayId],
  );
  const dayNumber = trip.days.findIndex((day) => day.id === dayId) + 1;
  const dayTz = currentDay?.timezone ?? trip.trip?.primary_timezone ?? 'UTC';
  const items = list.items;

  // The open sheet closes itself when its item disappears for a reason other than our own action
  // (those clear `selectedId` first), e.g. it was deleted on another device.
  useEffect(() => {
    if (selectedId !== null && !list.loading && !items.some((row) => row.id === selectedId)) {
      setSelectedId(null);
      toast.show({ message: 'Bu öğe başka bir cihazda silindi.' });
    }
  }, [selectedId, list.loading, items, toast]);

  const defaultCurrency = useMemo(
    () => [...items].reverse().find((row) => row.cost_currency !== null)?.cost_currency ?? 'TRY',
    [items],
  );

  const goToDay = useCallback(
    (id: string) => router.replace(`/trips/${tripId}/days/${id}`),
    [router, tripId],
  );
  const goToIdeas = useCallback(
    () => router.replace(`/trips/${tripId}/days/ideas`),
    [router, tripId],
  );

  const handleReorder = useCallback(
    (id: string, neighbours: DropNeighbours, options: { clearTime: boolean }) =>
      reorderItem(db, id, neighbours, options),
    [db],
  );
  const handleReorderError = useCallback(
    () => toast.show({ message: 'Sıra kaydedilemedi. Tekrar dene.' }),
    [toast],
  );
  const handleReordered = useCallback((item: ItineraryItem, position: number, total: number) => {
    void AccessibilityInfo.announceForAccessibility(
      `${item.title} taşındı, ${total} öğeden ${position}.`,
    );
  }, []);

  const moveTo = useCallback(
    (item: ItineraryItem, target: MoveTarget) => {
      setSelectedId(null);
      setPickerFor(null);
      void moveItemWithUndo(db, toast, item, neighboursOf(items, item.id), target);
    },
    [db, toast, items],
  );

  const handleRowAction = useCallback(
    (action: Exclude<RowAction, 'moveUp' | 'moveDown'>, item: ItineraryItem) => {
      switch (action) {
        case 'moveToDay':
          setSelectedId(null);
          setPickerFor(item);
          return;
        case 'moveToIdeas':
          moveTo(item, { kind: 'ideas' });
          return;
        case 'edit':
          setSelectedId(null);
          setForm({ item });
          return;
        case 'delete':
          setDeleteFor(item);
          return;
        default: {
          const unreachable: never = action;
          return unreachable;
        }
      }
    },
    [moveTo],
  );

  const submitForm = useCallback(
    async (input: UpdateItemInput): Promise<void> => {
      const editing = form?.item ?? null;
      if (editing === null) {
        await createItem(db, {
          tripId,
          dayId,
          kind: input.kind ?? 'activity',
          title: input.title ?? '',
          description: input.description,
          startLocal: input.startLocal,
          endLocal: input.endLocal,
          durationMinutes: input.durationMinutes,
          locationText: input.locationText,
          costMinor: input.costMinor,
          costCurrency: input.costCurrency,
          bookingRef: input.bookingRef,
          bookingUrl: input.bookingUrl,
        });
        setForm(null);
        return;
      }
      await updateItem(db, editing.id, input);
      setForm(null);
      // Editing a time never moves the row. If it now contradicts its neighbours, offer to place it.
      if (dayId !== null && input.startLocal !== undefined && input.startLocal !== null) {
        const fresh = await getItemsByDayId(db, dayId);
        if (isOutOfOrder(fresh, editing.id)) {
          toast.show({
            message: 'Saat sırası dışında.',
            action: {
              label: 'Saate göre yerleştir',
              onPress: () => void placeItemByTime(db, editing.id),
            },
          });
        }
      }
    },
    [db, form, tripId, dayId, toast],
  );

  const confirmDelete = useCallback(async () => {
    const item = deleteFor;
    setDeleteFor(null);
    if (item === null) {
      return;
    }
    setSelectedId(null);
    try {
      await deleteItem(db, item.id);
      toast.show({ message: 'Silindi' });
    } catch {
      toast.show({ message: 'Silinemedi. Tekrar dene.' });
    }
  }, [db, deleteFor, toast]);

  const openAdd = useCallback(() => setForm({ item: null }), []);

  const pageTitle = trip.trip?.name ?? 'Seyahat';
  const subtitle = mode === 'ideas' ? 'Fikirler' : 'Zaman Çizelgesi';

  if (trip.loading || list.loading) {
    return (
      <View style={[styles.root, { backgroundColor: theme.color.surfaceRaised }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <PageHeader title={pageTitle} subtitle={subtitle} />
        <View style={{ gap: theme.space.lg, padding: theme.space.lg }}>
          <Skeleton shape="rect" height={80} />
          <Skeleton shape="rect" height={56} />
          {[0, 1, 2].map((key) => (
            <View key={key} style={[styles.skeletonRow, { gap: theme.space.md }]}>
              <View style={{ width: 54 }}>
                <Skeleton shape="rect" height={40} />
              </View>
              <View style={styles.flex}>
                <Skeleton shape="rect" height={96} />
              </View>
            </View>
          ))}
        </View>
      </View>
    );
  }

  if (trip.error !== null) {
    return (
      <View style={[styles.root, { backgroundColor: theme.color.surfaceRaised }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <PageHeader title={pageTitle} subtitle={subtitle} />
        <ErrorState
          title="Veriler yüklenemedi"
          message="Bu seyahat cihazdan okunamadı."
          onRetry={trip.refresh}
        />
      </View>
    );
  }

  if (mode === 'day' && currentDay === null) {
    const first = trip.days[0];
    return (
      <View style={[styles.root, { backgroundColor: theme.color.surfaceRaised }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <PageHeader title={pageTitle} subtitle={subtitle} />
        <EmptyState
          icon={CalendarOff}
          title="Bu gün artık yok"
          description="Seyahat tarihleri başka bir cihazda değişmiş olabilir."
          action={
            first === undefined
              ? undefined
              : { label: 'İlk güne git', onPress: () => goToDay(first.id) }
          }
        />
      </View>
    );
  }

  const header = (
    <View>
      <View style={styles.syncRow}>
        <SyncIndicator />
      </View>
      {mode === 'ideas' || currentDay === null ? (
        <IdeasHeader />
      ) : (
        <DayHeader day={currentDay} dayNumber={dayNumber} />
      )}
      <DayStrip
        days={trip.days}
        activeDayId={dayId}
        ideasCount={counts.ideas}
        onSelectDay={goToDay}
        onSelectIdeas={goToIdeas}
      />
      <DaySummary
        countLabel={itemCountLabel(items.length, mode)}
        totals={costTotals(items)}
        onAdd={openAdd}
      />
    </View>
  );

  const footer =
    items.length === 0 ? null : (
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={mode === 'ideas' ? 'Fikir ekle' : 'Bu güne ekle'}
        onPress={openAdd}
        style={[
          styles.addRow,
          {
            minHeight: 48,
            marginTop: theme.space.sm,
            borderRadius: theme.radius.xl,
            borderColor: theme.color.outline,
            gap: theme.space.sm,
          },
        ]}
      >
        <Plus size={16} color={theme.color.textMuted} />
        <Text variant="labelLarge" tone="textMuted">
          {mode === 'ideas' ? 'Fikir ekle' : 'Bu güne ekle'}
        </Text>
      </PressableScale>
    );

  const empty =
    list.error !== null ? (
      <ErrorState
        title="Okunamadı"
        message={
          mode === 'ideas' ? 'Fikirler cihazdan okunamadı.' : 'Bu günün planı cihazdan okunamadı.'
        }
        onRetry={list.refresh}
      />
    ) : mode === 'ideas' ? (
      <EmptyState
        icon={Lightbulb}
        title="Henüz fikir yok"
        description="Gitmek istediğin ama gününü bilmediğin yerleri buraya ekle."
        action={{ label: 'Fikir ekle', onPress: openAdd }}
      />
    ) : (
      <EmptyState
        icon={CalendarDays}
        title="Bu gün henüz boş"
        description="Saatli bir plan ya da sadece bir hatırlatma ekle. Sırayı sonra sürükleyerek değiştirebilirsin."
        action={{ label: 'Ekle', onPress: openAdd }}
      />
    );

  const formDate = formBaseDate(form?.item ?? null, currentDay?.date ?? null);

  return (
    <View style={[styles.root, { backgroundColor: theme.color.surfaceRaised }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <PageHeader title={pageTitle} subtitle={subtitle} />

      <TimelineList
        items={items}
        mode={mode}
        dayTz={dayTz}
        onOpen={(item) => setSelectedId(item.id)}
        onReorder={handleReorder}
        onRowAction={handleRowAction}
        onReorderError={handleReorderError}
        onReordered={handleReordered}
        onRefresh={triggerSync}
        header={header}
        footer={footer}
        empty={empty}
      />

      <ItemDetailSheet
        itemId={selectedId}
        siblings={items}
        mode={mode}
        dayTz={dayTz}
        showZone={currentDay !== null && zoneLine(dayTz, currentDay.date) !== null}
        onClose={() => setSelectedId(null)}
        onEdit={(item) => handleRowAction('edit', item)}
        onMoveToDay={(item) => handleRowAction('moveToDay', item)}
        onMoveToIdeas={(item) => handleRowAction('moveToIdeas', item)}
        onPlaceByTime={(item) => void placeItemByTime(db, item.id)}
        onDelete={(item) => handleRowAction('delete', item)}
      />

      <DayPickerSheet
        visible={pickerFor !== null}
        days={trip.days}
        counts={counts}
        currentDayId={pickerFor?.day_id ?? null}
        includeIdeas={pickerFor?.day_id !== null}
        onPick={(target) => {
          if (pickerFor !== null) moveTo(pickerFor, target);
        }}
        onDismiss={() => setPickerFor(null)}
      />

      {form !== null ? (
        <ItemFormModal
          item={form.item}
          context={{ baseDate: mode === 'ideas' ? null : formDate, zone: dayTz }}
          defaultCurrency={defaultCurrency}
          onSubmit={submitForm}
          onClose={() => setForm(null)}
        />
      ) : null}

      <Dialog
        visible={deleteFor !== null}
        title="Silinsin mi?"
        message={
          deleteFor === null
            ? undefined
            : `"${deleteFor.title}" bu cihazdan ve eşitlenince diğer cihazlardan kaldırılır.`
        }
        onRequestClose={() => setDeleteFor(null)}
        actions={[
          { label: 'Sil', tone: 'danger', onPress: () => void confirmDelete() },
          { label: 'Vazgeç', onPress: () => setDeleteFor(null) },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  skeletonRow: { flexDirection: 'row' },
  syncRow: { alignItems: 'flex-end', minHeight: 24 },
  addRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderStyle: 'dashed',
  },
});
