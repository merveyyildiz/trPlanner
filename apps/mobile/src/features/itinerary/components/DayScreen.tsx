import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { Stack, useRouter } from 'expo-router';
import { CalendarOff, CalendarDays, Lightbulb, Plus } from 'lucide-react-native';
import { isOutOfOrder, type StayBand } from '@trplanner/shared';

import { useDb } from '@/features/data/DatabaseProvider';
import {
  createMeal,
  MEAL_MESSAGES,
  updateMeal,
  type MealDetailInput,
} from '@/features/meals/operations';
import { useTripMealDetails } from '@/features/meals/use-meal';
import { DayNotesStrip } from '@/features/notes/components/DayNotesStrip';
import { dayContextLabel } from '@/features/notes/note-format';
import {
  keepActionLabel,
  keptToast,
  withDocumentsSentence,
} from '@/features/documents/document-model';
import { useDocumentCountFor } from '@/features/documents/use-documents';
import { itemDeleteMessage, stayDeleteMessage } from '@/features/expenses/expense-model';
import { useLinkedExpenseSummaryFor } from '@/features/expenses/use-expenses';
import { useNoteCount } from '@/features/notes/use-note-count';
import { useReminderUi } from '@/features/reminders/components/ReminderUiProvider';
import { useReminderPlatform } from '@/features/reminders/RemindersProvider';
import type { ReminderSubject } from '@/features/reminders/subject';
import { useActiveReminderTargets } from '@/features/reminders/use-reminders';
import { StayDetailSheet } from '@/features/stays/components/StayDetailSheet';
import { StayFormModal } from '@/features/stays/components/StayFormModal';
import { createStay, deleteStay, updateStay } from '@/features/stays/operations';
import { getStayById } from '@/features/stays/repository';
import type { StayFormInput } from '@/features/stays/stay-form';
import type { Stay } from '@/features/stays/types';
import { useStays } from '@/features/stays/use-stays';
import { SyncIndicator } from '@/features/sync/SyncIndicator';
import { useSync } from '@/features/sync/SyncProvider';
import { TransportDetailSheet } from '@/features/transport/components/TransportDetailSheet';
import { TransportFormModal } from '@/features/transport/components/TransportFormModal';
import {
  TRANSPORT_MESSAGES,
  createTransport,
  deleteTransport,
  updateTransport,
} from '@/features/transport/operations';
import type { TransportFormInput } from '@/features/transport/transport-form';
import { getActiveTransport } from '@/features/transport/repository';
import type { TransportDetail } from '@/features/transport/types';
import { cityOfDestination } from '@/features/trips/trip-form';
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
  type ItemKind,
} from '@/ui';

import { storedItemsOf, storedNeighboursOf, type DayRow, type DerivedRow } from '../day-timeline';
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
import { getItemById, getItemsByDayId } from '../repository';
import { zoneLine } from '../timeline-model';
import type { ItineraryItem } from '../types';
import { useIdeas, useItemCounts } from '../use-items';
import { useDayTimeline } from '../use-day-timeline';
import { DayHeader, DayStrip, DaySummary, IdeasHeader } from './DayChrome';
import { dayChipLabel } from './DayField';
import { DayPickerSheet, type MoveTarget } from './DayPickerSheet';
import { StayBandStrip, type DerivedExtras } from './DerivedRow';
import { ItemDetailSheet } from './ItemDetailSheet';
import { ItemFormHost } from './ItemFormHost';
import { KindPickerSheet, type AddKind } from './KindPickerSheet';
import { TimelineList } from './TimelineList';
import type { RowAction } from './TimelineRow';

type FormState =
  | { kind: 'item'; item: ItineraryItem | null; initialKind?: ItemKind; focusTime?: boolean }
  | {
      kind: 'transport';
      item: ItineraryItem | null;
      detail: TransportDetail | null;
      focusTime?: boolean;
    }
  | { kind: 'stay'; stay: Stay | null; focusTime?: 'check_in' | 'check_out' }
  | null;

export type DayScreenProps = {
  tripId: string;
  /** null shows Fikirler (the trip's ideas) with the same list and row components. */
  dayId: string | null;
  /**
   * `item:<id>` or `stay:<id>`: open that record's sheet once (the overview links here). Handled a
   * single time per value, and only when the record is on this day.
   */
  open?: string;
};

export function DayScreen({ tripId, dayId, open }: DayScreenProps) {
  const theme = useTheme();
  const router = useRouter();
  const db = useDb();
  const toast = useToast();
  const { triggerSync } = useSync();
  const reminderUi = useReminderUi();
  const reminderPlatform = useReminderPlatform();
  const mode = dayId === null ? 'ideas' : 'day';

  const trip = useTripDetail(tripId);
  const timeline = useDayTimeline(dayId ?? '');
  const ideas = useIdeas(tripId);
  const stayList = useStays(tripId);
  const counts = useItemCounts(tripId);
  const meals = useTripMealDetails(tripId);
  // Bells come from the same SQLite data as the rows (ideas have no timeline, so no bells).
  const activeReminderKeys = useActiveReminderTargets(dayId);
  const notificationsOff =
    reminderPlatform.permission === 'denied' ||
    (reminderPlatform.permission === 'undetermined' && reminderPlatform.prePromptSeen);
  const list = mode === 'ideas' ? ideas : timeline;

  const [selectedId, setSelectedId] = useState<string | null>(null);
  // True when the sheet was opened from a derived arrival row (its item lives on another day).
  const [fromDerived, setFromDerived] = useState(false);
  const [stayId, setStayId] = useState<string | null>(null);
  const [kindPickerOpen, setKindPickerOpen] = useState(false);
  const [form, setForm] = useState<FormState>(null);
  const [pickerFor, setPickerFor] = useState<ItineraryItem | null>(null);
  const [deleteFor, setDeleteFor] = useState<ItineraryItem | null>(null);
  const [deleteStayFor, setDeleteStayFor] = useState<Stay | null>(null);

  const currentDay = useMemo(
    () => trip.days.find((day) => day.id === dayId) ?? null,
    [trip.days, dayId],
  );
  const dayNumber = trip.days.findIndex((day) => day.id === dayId) + 1;
  const dayTz = currentDay?.timezone ?? trip.trip?.primary_timezone ?? 'UTC';

  const rows = useMemo<readonly DayRow[]>(
    () =>
      mode === 'ideas'
        ? ideas.items.map((item): DayRow => ({ kind: 'stored', item }))
        : timeline.rows,
    [mode, ideas.items, timeline.rows],
  );
  const items = useMemo(() => storedItemsOf(rows), [rows]);
  const staysById = useMemo(
    () => new Map(stayList.stays.map((stay) => [stay.id, stay])),
    [stayList.stays],
  );
  const destinationCities = useMemo(
    () =>
      trip.destinations.flatMap((destination) => {
        const city = cityOfDestination(destination);
        return city === null ? [] : [city];
      }),
    [trip.destinations],
  );

  const derivedExtras = useMemo(() => {
    const out: Record<string, DerivedExtras> = {};
    for (const row of rows) {
      if (row.kind !== 'derived') continue;
      if (row.row.kind === 'arrival') {
        out[row.row.rowId] = {
          bookingRef: timeline.arrivalSources[row.row.itemId]?.item.booking_ref ?? null,
          address: null,
        };
      } else {
        const stay = staysById.get(row.row.stayId);
        out[row.row.rowId] = {
          bookingRef: stay?.booking_ref ?? null,
          address: stay?.address ?? null,
        };
      }
    }
    return out;
  }, [rows, timeline.arrivalSources, staysById]);

  const selectedItem =
    selectedId === null
      ? null
      : (items.find((row) => row.id === selectedId) ??
        timeline.arrivalSources[selectedId]?.item ??
        null);
  const selectedTransport =
    selectedId === null
      ? null
      : (timeline.transportByItemId[selectedId] ??
        timeline.arrivalSources[selectedId]?.transport ??
        null);
  const transportSheet = selectedItem?.kind === 'transport' && selectedTransport !== null;
  const selectedStay = stayId === null ? null : (staysById.get(stayId) ?? null);

  // The open sheet closes itself when its record disappears for a reason other than our own action
  // (those clear the id first), e.g. it was deleted on another device.
  useEffect(() => {
    if (selectedId !== null && !list.loading && selectedItem === null) {
      setSelectedId(null);
      toast.show({ message: 'Bu öğe başka bir cihazda silindi.' });
    }
  }, [selectedId, list.loading, selectedItem, toast]);
  useEffect(() => {
    if (stayId !== null && !stayList.loading && selectedStay === null) {
      setStayId(null);
      toast.show({ message: 'Bu konaklama başka bir cihazda silindi.' });
    }
  }, [stayId, stayList.loading, selectedStay, toast]);

  const deleteItemNotes = useNoteCount(
    deleteFor === null ? null : { kind: 'item', itemId: deleteFor.id },
  );
  const deleteStayNotes = useNoteCount(
    deleteStayFor === null ? null : { kind: 'stay', stayId: deleteStayFor.id },
  );

  const deleteItemExpenses = useLinkedExpenseSummaryFor(
    deleteFor === null ? null : { kind: 'item', itemId: deleteFor.id },
  );
  const deleteStayExpenses = useLinkedExpenseSummaryFor(
    deleteStayFor === null ? null : { kind: 'stay', stayId: deleteStayFor.id },
  );

  const deleteItemDocuments = useDocumentCountFor(
    deleteFor === null ? null : { kind: 'item', itemId: deleteFor.id },
  );
  const deleteStayDocuments = useDocumentCountFor(
    deleteStayFor === null ? null : { kind: 'stay', stayId: deleteStayFor.id },
  );

  const handledOpen = useRef<string | null>(null);
  useEffect(() => {
    if (open === undefined) {
      // The param was cleared after handling, so the same link can open its sheet again.
      handledOpen.current = null;
      return;
    }
    if (handledOpen.current === open || list.loading || stayList.loading) {
      return;
    }
    const [kind, id] = open.split(':');
    if (kind === 'item' && id !== undefined && items.some((row) => row.id === id)) {
      handledOpen.current = open;
      router.setParams({ open: undefined });
      setFromDerived(false);
      setSelectedId(id);
    } else if (kind === 'stay' && id !== undefined && staysById.has(id)) {
      handledOpen.current = open;
      router.setParams({ open: undefined });
      setStayId(id);
    } else {
      // Not on this day (moved or deleted since the link was made): drop the request so a later
      // sync cannot pop the sheet open unprompted.
      handledOpen.current = open;
      router.setParams({ open: undefined });
    }
  }, [open, list.loading, stayList.loading, items, staysById, router]);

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
      // Derived rows are never neighbours: the undo slot is among stored items only.
      void moveItemWithUndo(db, toast, item, storedNeighboursOf(rows, item.id), target);
    },
    [db, toast, rows],
  );

  const detailFor = useCallback(
    (item: ItineraryItem): TransportDetail | null =>
      timeline.transportByItemId[item.id] ?? timeline.arrivalSources[item.id]?.transport ?? null,
    [timeline.transportByItemId, timeline.arrivalSources],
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
          setForm(
            item.kind === 'transport'
              ? { kind: 'transport', item, detail: detailFor(item) }
              : { kind: 'item', item },
          );
          return;
        case 'delete':
          setDeleteFor(item);
          return;
        case 'copyRef':
          if (item.booking_ref !== null && item.booking_ref !== '') {
            void Clipboard.setStringAsync(item.booking_ref);
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            toast.show({ message: 'Rezervasyon kodu kopyalandı' });
          }
          return;
        default: {
          const unreachable: never = action;
          return unreachable;
        }
      }
    },
    [moveTo, detailFor, toast],
  );

  const openItem = useCallback((item: ItineraryItem) => {
    setFromDerived(false);
    setSelectedId(item.id);
  }, []);
  const openDerived = useCallback((row: DerivedRow) => {
    if (row.kind === 'arrival') {
      setFromDerived(true);
      setSelectedId(row.itemId);
    } else {
      setStayId(row.stayId);
    }
  }, []);
  const openBand = useCallback((band: StayBand) => setStayId(band.stayId), []);

  const submitItem = useCallback(
    async (input: UpdateItemInput, meal?: MealDetailInput): Promise<void> => {
      const editing = form?.kind === 'item' ? form.item : null;
      if (editing === null) {
        const base = {
          tripId,
          dayId,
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
        };
        if (input.kind === 'meal') {
          await createMeal(db, { ...base, ...meal });
        } else {
          await createItem(db, { ...base, kind: input.kind ?? 'activity' });
        }
        setForm(null);
        return;
      }
      if (input.kind === 'meal') {
        const result = await updateMeal(db, editing.id, { ...input, ...meal });
        if (result.detailRetired) {
          toast.show({ message: MEAL_MESSAGES.detailRetired });
        }
      } else {
        await updateItem(db, editing.id, input);
      }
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

  // The saved transport as the reminder section sees it, for the one-tap suggestion in the toast.
  const createdSubject = useCallback(
    async (id: string): Promise<ReminderSubject | null> => {
      const [item, detail] = await Promise.all([getItemById(db, id), getActiveTransport(db, id)]);
      return item === null ? null : { type: 'item', item, transportMode: detail?.mode ?? null };
    },
    [db],
  );

  const submitTransport = useCallback(
    async (input: TransportFormInput): Promise<void> => {
      const editing = form?.kind === 'transport' ? form.item : null;
      if (editing === null) {
        const createdId = await createTransport(db, { tripId, ...input });
        reminderUi.announceCreated(await createdSubject(createdId));
      } else {
        const result = await updateTransport(db, editing.id, input);
        if (result.detailRetired) {
          toast.show({ message: TRANSPORT_MESSAGES.detailRetired });
        }
      }
      setForm(null);
    },
    [db, form, tripId, toast, reminderUi, createdSubject],
  );

  const submitStay = useCallback(
    async (input: StayFormInput): Promise<void> => {
      const editing = form?.kind === 'stay' ? form.stay : null;
      if (editing === null) {
        const createdId = await createStay(db, { tripId, ...input });
        const created = await getStayById(db, createdId);
        reminderUi.announceCreated(created === null ? null : { type: 'stay', stay: created });
      } else {
        await updateStay(db, editing.id, input);
      }
      setForm(null);
    },
    [db, form, tripId, toast, reminderUi],
  );

  const confirmDelete = useCallback(
    async (keep: boolean) => {
      // The button label already said what is kept; a count that is still loading must not turn the choice off.
      const keepExpenses = keep;
      const keepDocuments = keep;
      const item = deleteFor;
      setDeleteFor(null);
      if (item === null) {
        return;
      }
      setSelectedId(null);
      try {
        if (item.kind === 'transport') {
          await deleteTransport(db, item.id, { keepExpenses, keepDocuments });
        } else {
          await deleteItem(db, item.id, { keepExpenses, keepDocuments });
        }
        toast.show({
          message: keep ? keptToast(deleteItemExpenses.count, deleteItemDocuments) : 'Silindi',
        });
      } catch {
        toast.show({ message: 'Silinemedi. Tekrar dene.' });
      }
    },
    [db, deleteFor, deleteItemExpenses.count, deleteItemDocuments, toast],
  );

  const confirmDeleteStay = useCallback(
    async (keep: boolean) => {
      const keepExpenses = keep;
      const keepDocuments = keep;
      const stay = deleteStayFor;
      setDeleteStayFor(null);
      if (stay === null) {
        return;
      }
      setStayId(null);
      try {
        await deleteStay(db, stay.id, { keepExpenses, keepDocuments });
        toast.show({
          message: keep ? keptToast(deleteStayExpenses.count, deleteStayDocuments) : 'Silindi',
        });
      } catch {
        toast.show({ message: 'Silinemedi. Tekrar dene.' });
      }
    },
    [db, deleteStayFor, deleteStayExpenses.count, deleteStayDocuments, toast],
  );

  const openAdd = useCallback(() => {
    setKindPickerOpen(true);
  }, []);

  const pickKind = useCallback((kind: AddKind) => {
    setKindPickerOpen(false);
    switch (kind) {
      case 'activity':
      case 'meal':
      case 'note':
        setForm({ kind: 'item', item: null, initialKind: kind });
        return;
      case 'transport':
        setForm({ kind: 'transport', item: null, detail: null });
        return;
      case 'stay':
        setForm({ kind: 'stay', stay: null });
        return;
      default: {
        const unreachable: never = kind;
        return unreachable;
      }
    }
  }, []);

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
      {mode === 'day' && currentDay !== null ? (
        <DayNotesStrip
          dayId={currentDay.id}
          contextLabel={dayContextLabel(dayNumber, currentDay.date)}
        />
      ) : null}
      {timeline.bands.map((band) => (
        <StayBandStrip key={band.stayId} band={band} onPress={openBand} />
      ))}
    </View>
  );

  const footer =
    rows.length === 0 ? null : (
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
        description="Saatli bir plan, bir ulaşım ya da konaklama ekle. Sırayı sonra sürükleyerek değiştirebilirsin."
        action={{ label: 'Ekle', onPress: openAdd }}
      />
    );

  const itemForm = form?.kind === 'item' ? form : null;
  const formDate = formBaseDate(itemForm?.item ?? null, currentDay?.date ?? null);
  const transportFormDay =
    form?.kind === 'transport' && form.item !== null
      ? (trip.days.find((day) => day.id === form.item?.day_id) ?? currentDay)
      : currentDay;
  const departureDayLabel =
    fromDerived && selectedItem !== null && selectedItem.start_local !== null
      ? dayChipLabel(trip.days, selectedItem.start_local.slice(0, 10))
      : null;

  return (
    <View style={[styles.root, { backgroundColor: theme.color.surfaceRaised }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <PageHeader title={pageTitle} subtitle={subtitle} />

      <TimelineList
        rows={rows}
        transportByItemId={timeline.transportByItemId}
        mealByItemId={meals.mealByItemId}
        derivedExtras={derivedExtras}
        mode={mode}
        dayTz={dayTz}
        activeReminderKeys={activeReminderKeys}
        notificationsOff={notificationsOff}
        onOpen={openItem}
        onOpenDerived={openDerived}
        onReorder={handleReorder}
        onRowAction={handleRowAction}
        onReorderError={handleReorderError}
        onReordered={handleReordered}
        onRefresh={triggerSync}
        header={header}
        footer={footer}
        empty={empty}
      />

      <KindPickerSheet
        visible={kindPickerOpen}
        ideas={mode === 'ideas'}
        onPick={pickKind}
        onDismiss={() => setKindPickerOpen(false)}
      />

      <ItemDetailSheet
        itemId={transportSheet ? null : selectedId}
        siblings={items}
        mode={mode}
        dayTz={dayTz}
        showZone={currentDay !== null && zoneLine(dayTz, currentDay.date) !== null}
        onClose={() => setSelectedId(null)}
        onEdit={(item) => handleRowAction('edit', item)}
        onMoveToDay={(item) => handleRowAction('moveToDay', item)}
        onMoveToIdeas={(item) => handleRowAction('moveToIdeas', item)}
        onPlaceByTime={(item) => void placeItemByTime(db, item.id)}
        onAddTime={(item) => {
          if (mode === 'ideas') {
            // The item form has no day or time in Fikirler: placing it on a day comes first.
            handleRowAction('moveToDay', item);
            return;
          }
          setSelectedId(null);
          setForm({ kind: 'item', item, focusTime: true });
        }}
        onDelete={(item) => handleRowAction('delete', item)}
      />

      <TransportDetailSheet
        item={transportSheet ? selectedItem : null}
        transport={selectedTransport}
        departureDayLabel={departureDayLabel}
        onClose={() => setSelectedId(null)}
        onEdit={(item) => handleRowAction('edit', item)}
        onDelete={(item) => handleRowAction('delete', item)}
        onAddTime={(item) => {
          setSelectedId(null);
          setForm({ kind: 'transport', item, detail: detailFor(item), focusTime: true });
        }}
        onGoToDeparture={(item) => {
          setSelectedId(null);
          if (item.day_id !== null) goToDay(item.day_id);
        }}
      />

      <StayDetailSheet
        stay={selectedStay}
        onClose={() => setStayId(null)}
        onEdit={(stay) => {
          setStayId(null);
          setForm({ kind: 'stay', stay });
        }}
        onDelete={(stay) => setDeleteStayFor(stay)}
        onAddTime={(stay, anchor) => {
          setStayId(null);
          setForm({ kind: 'stay', stay, focusTime: anchor });
        }}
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

      {itemForm !== null ? (
        <ItemFormHost
          item={itemForm.item}
          initialKind={itemForm.initialKind}
          context={{ baseDate: mode === 'ideas' ? null : formDate, zone: dayTz }}
          defaultCurrency={defaultCurrency}
          focusTime={itemForm.focusTime}
          onSubmit={submitItem}
          onClose={() => setForm(null)}
        />
      ) : null}

      {form?.kind === 'transport' && transportFormDay !== null ? (
        <TransportFormModal
          item={form.item}
          detail={form.detail}
          days={trip.days}
          destinations={destinationCities}
          currentDay={transportFormDay}
          defaultCurrency={defaultCurrency}
          focusTime={form.focusTime}
          onSubmit={submitTransport}
          onClose={() => setForm(null)}
        />
      ) : null}

      {form?.kind === 'stay' && currentDay !== null ? (
        <StayFormModal
          stay={form.stay}
          days={trip.days}
          currentDay={currentDay}
          defaultCurrency={defaultCurrency}
          focusTime={form.focusTime}
          onSubmit={submitStay}
          onClose={() => setForm(null)}
        />
      ) : null}

      <Dialog
        visible={deleteFor !== null}
        title={deleteFor?.kind === 'transport' ? 'Bu ulaşım silinsin mi?' : 'Silinsin mi?'}
        message={
          deleteFor === null
            ? undefined
            : withDocumentsSentence(
                itemDeleteMessage(deleteFor.title, deleteItemNotes, deleteItemExpenses),
                deleteItemDocuments,
              )
        }
        onRequestClose={() => setDeleteFor(null)}
        actions={[
          { label: 'Sil', tone: 'danger', onPress: () => void confirmDelete(false) },
          ...keepActions(
            deleteItemExpenses.count,
            deleteItemDocuments,
            () => void confirmDelete(true),
          ),
          { label: 'Vazgeç', onPress: () => setDeleteFor(null) },
        ]}
      />

      <Dialog
        visible={deleteStayFor !== null}
        title={deleteStayFor === null ? 'Silinsin mi?' : `${deleteStayFor.name} silinsin mi?`}
        message={withDocumentsSentence(
          stayDeleteMessage(deleteStayNotes, deleteStayExpenses),
          deleteStayDocuments,
        )}
        onRequestClose={() => setDeleteStayFor(null)}
        actions={[
          { label: 'Sil', tone: 'danger', onPress: () => void confirmDeleteStay(false) },
          ...keepActions(
            deleteStayExpenses.count,
            deleteStayDocuments,
            () => void confirmDeleteStay(true),
          ),
          { label: 'Vazgeç', onPress: () => setDeleteStayFor(null) },
        ]}
      />
    </View>
  );
}

// The third dialog action, named for what the record has (expenses, documents or both).
function keepActions(
  expenses: number,
  documents: number,
  onPress: () => void,
): { label: string; onPress: () => void }[] {
  const label = keepActionLabel(expenses, documents);
  return label === null ? [] : [{ label, onPress }];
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
