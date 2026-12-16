import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SearchX } from 'lucide-react-native';

import { useDb } from '@/features/data/DatabaseProvider';
import { tripDocumentsSentence } from '@/features/documents/document-model';
import { useTripDocumentUsage } from '@/features/documents/use-documents';
import { tripExpenseCountsPhrase } from '@/features/expenses/expense-model';
import { useTripExpenseCounts } from '@/features/expenses/use-expenses';
import { NotesSection } from '@/features/notes/components/NotesSection';
import { StayFormModal } from '@/features/stays/components/StayFormModal';
import { createStay } from '@/features/stays/operations';
import type { StayFormInput } from '@/features/stays/stay-form';
import { SyncIndicator } from '@/features/sync/SyncIndicator';
import { TransportFormModal } from '@/features/transport/components/TransportFormModal';
import { createTransport } from '@/features/transport/operations';
import type { TransportFormInput } from '@/features/transport/transport-form';
import { removeCover } from '@/features/trips/cover-store';
import { deleteTrip } from '@/features/trips/trip-operations';
import { cityOfDestination } from '@/features/trips/trip-form';
import { useTripDetail } from '@/features/trips/use-trips';
import {
  Banner,
  Button,
  EmptyState,
  ErrorState,
  PageHeader,
  Screen,
  Sheet,
  Text,
  useTheme,
  useToast,
} from '@/ui';

import {
  dayRows,
  headerModel,
  nextSection,
  nightGaps,
  stayRows,
  todayShortcut,
  transportRows,
} from '../overview-model';
import { useOverviewData } from '../use-overview-data';
import { useNow } from '../use-now';
import {
  DaysSection,
  HeaderBlock,
  NextSectionView,
  PinnedNotesSection,
  StaysSection,
  TodayButton,
  TransportSectionView,
} from './OverviewSections';
import { tripProgressLabel } from '@/features/trips/trip-card-model';
import { OverviewSkeleton } from './OverviewParts';

type FormState = { kind: 'stay' | 'transport'; dayId: string } | null;

export function OverviewScreen({ tripId }: { tripId: string }) {
  const router = useRouter();
  const theme = useTheme();
  const db = useDb();
  const toast = useToast();
  const { trip, destinations, days, loading, error, refresh } = useTripDetail(tripId);
  const { counts: expenseCounts } = useTripExpenseCounts(tripId);
  const { usage: documentUsage } = useTripDocumentUsage(tripId);
  const data = useOverviewData(tripId);
  const now = useNow();
  const [form, setForm] = useState<FormState>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const items = data.items.data;
  const stays = data.stays.data;

  const header = useMemo(
    () => (trip === null ? null : headerModel(trip, days, destinations, now)),
    [trip, days, destinations, now],
  );
  const today = useMemo(
    () => (trip === null ? null : todayShortcut(trip, days, now)),
    [trip, days, now],
  );
  const next = useMemo(
    () => (trip === null ? null : nextSection({ trip, days, items, stays, now })),
    [trip, days, items, stays, now],
  );
  const stayList = useMemo(() => stayRows(stays, days), [stays, days]);
  const gaps = useMemo(
    () => nightGaps(stays, trip?.start_date ?? null, trip?.end_date ?? null),
    [stays, trip?.start_date, trip?.end_date],
  );
  const legs = useMemo(
    () => transportRows(items, data.transports.data),
    [items, data.transports.data],
  );
  const dayList = useMemo(
    () => dayRows(days, destinations, items, now),
    [days, destinations, items, now],
  );
  const destinationCities = useMemo(
    () =>
      destinations.flatMap((destination) => {
        const city = cityOfDestination(destination);
        return city === null ? [] : [city];
      }),
    [destinations],
  );
  const defaultCurrency = useMemo(
    () => [...items].reverse().find((row) => row.cost_currency !== null)?.cost_currency ?? 'TRY',
    [items],
  );

  const goToDay = useCallback(
    (dayId: string | null, open?: string) => {
      if (dayId === null) return;
      const suffix = open === undefined ? '' : `?open=${encodeURIComponent(open)}`;
      router.navigate(`/trips/${tripId}/days/${dayId}${suffix}`);
    },
    [router, tripId],
  );

  const goBack = (): void => router.push('/trips');

  if (loading || data.loading) {
    return (
      <View style={[styles.root, { backgroundColor: theme.color.surfaceRaised }]}>
        <PageHeader title="..." subtitle="Genel Bakış" onBack={goBack} />
        <Screen edges={['left', 'right']}>
          <OverviewSkeleton />
        </Screen>
      </View>
    );
  }
  if (error !== null) {
    return (
      <View style={[styles.root, { backgroundColor: theme.color.surfaceRaised }]}>
        <PageHeader title="Hata" subtitle="Genel Bakış" onBack={goBack} />
        <Screen edges={['left', 'right']}>
          <ErrorState
            title="Okunamadı"
            message="Seyahat cihazdan okunamadı."
            retryLabel="Tekrar dene"
            onRetry={refresh}
          />
        </Screen>
      </View>
    );
  }
  if (trip === null || header === null || next === null) {
    return (
      <View style={[styles.root, { backgroundColor: theme.color.surfaceRaised }]}>
        <PageHeader title="Bulunamadı" onBack={goBack} />
        <Screen edges={['left', 'right']}>
          <EmptyState
            icon={SearchX}
            title="Seyahat bulunamadı"
            description="Bu seyahat silinmiş olabilir."
            action={{ label: 'Seyahatlerime dön', onPress: () => router.replace('/trips') }}
          />
        </Screen>
      </View>
    );
  }

  const confirmDelete = async (): Promise<void> => {
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteTrip(db, trip.id);
      removeCover(trip.id);
      setConfirmingDelete(false);
      router.replace('/trips');
    } catch {
      setDeleteError('Seyahat silinemedi. Lütfen tekrar dene.');
      setDeleting(false);
    }
  };

  const hasDays = days.length > 0;
  const firstGapDay =
    gaps[0] === undefined ? undefined : days.find((day) => day.date === gaps[0]?.from);
  const stayFormDay =
    form?.kind === 'stay' ? (days.find((day) => day.id === form.dayId) ?? null) : null;
  const transportFormDay =
    form?.kind === 'transport' ? (days.find((day) => day.id === form.dayId) ?? null) : null;

  const submitStay = async (input: StayFormInput): Promise<void> => {
    await createStay(db, { tripId, ...input });
    toast.show({ message: 'Eklendi' });
    setForm(null);
  };
  const submitTransport = async (input: TransportFormInput): Promise<void> => {
    await createTransport(db, { tripId, ...input });
    toast.show({ message: 'Eklendi' });
    setForm(null);
  };

  return (
    <View style={[styles.root, { backgroundColor: theme.color.surfaceRaised }]}>
      <PageHeader title={trip.name} subtitle="Genel Bakış" onBack={goBack} />
      {/* The tab bar already clears the bottom inset; a bottom edge here would add a second gap. */}
      <Screen scroll edges={['left', 'right']}>
        <HeaderBlock
          header={header}
          progress={tripProgressLabel(trip, now)}
          stats={[
            { label: 'Gün', value: dayList.length },
            { label: 'Konaklama', value: stayList.length },
            { label: 'Ulaşım', value: legs.length },
          ]}
        />
        <SyncIndicator />

        {today !== null ? (
          <TodayButton shortcut={today} onPress={(dayId) => goToDay(dayId)} />
        ) : null}

        <NextSectionView
          model={next}
          error={data.items.error !== null || data.stays.error !== null}
          onRetry={() => {
            data.items.refresh();
            data.stays.refresh();
          }}
          onOpenRow={(row) => goToDay(row.dayId, `${row.open.kind}:${row.open.id}`)}
          onOpenProgress={(dayId, itemId) => goToDay(dayId, `item:${itemId}`)}
        />

        <PinnedNotesSection
          pinned={data.pinned.data}
          days={days}
          error={data.pinned.error !== null}
          onRetry={data.pinned.refresh}
        />

        <StaysSection
          rows={stayList}
          gaps={gaps}
          error={data.stays.error !== null}
          canAdd={hasDays}
          onRetry={data.stays.refresh}
          onOpen={(row) => goToDay(row.checkInDayId, `stay:${row.id}`)}
          onAdd={() => {
            const day = firstGapDay ?? days[0];
            if (day !== undefined) setForm({ kind: 'stay', dayId: day.id });
          }}
        />

        <TransportSectionView
          rows={legs}
          error={data.items.error !== null || data.transports.error !== null}
          canAdd={hasDays}
          onRetry={() => {
            data.items.refresh();
            data.transports.refresh();
          }}
          onOpen={(row) => goToDay(row.dayId, `item:${row.itemId}`)}
          onAdd={() => {
            const day = days[0];
            if (day !== undefined) setForm({ kind: 'transport', dayId: day.id });
          }}
        />

        {!hasDays ? (
          <Text variant="bodySmall" tone="textMuted">
            Konaklama ve ulaşım eklemek için seyahate başlangıç ve bitiş tarihi ekle.
          </Text>
        ) : null}

        {hasDays ? (
          <DaysSection
            rows={dayList}
            error={data.items.error !== null}
            onRetry={data.items.refresh}
            onOpen={(dayId) => goToDay(dayId)}
          />
        ) : null}

        <NotesSection
          target={{ kind: 'trip', tripId }}
          contextLabel="Seyahat"
          title="Seyahat notları"
        />

        <View style={{ gap: theme.space.sm }}>
          <Button
            label="Düzenle"
            variant="secondary"
            onPress={() => router.push(`/trips/create?tripId=${trip.id}`)}
          />
          <Button label="Seyahati sil" variant="ghost" onPress={() => setConfirmingDelete(true)} />
        </View>

        <Sheet
          visible={confirmingDelete}
          onDismiss={() => setConfirmingDelete(false)}
          title="Seyahat silinsin mi?"
        >
          <Text variant="bodyMedium" tone="textMuted">
            {expenseCounts.expenses + expenseCounts.budgets > 0
              ? `"${trip.name}" ve içindeki tüm günler, destinasyonlar, ulaşım, konaklama, notlar, ${tripExpenseCountsPhrase(expenseCounts)} silinecek.`
              : `"${trip.name}" ve içindeki tüm günler, destinasyonlar, ulaşım, konaklama ve notlar silinecek.`}
            {tripDocumentsSentence(documentUsage.count)}
          </Text>
          {deleteError !== null ? <Banner variant="error" message={deleteError} /> : null}
          <Button label="Evet, sil" onPress={() => void confirmDelete()} loading={deleting} />
          <Button label="Vazgeç" variant="ghost" onPress={() => setConfirmingDelete(false)} />
        </Sheet>
      </Screen>

      {form?.kind === 'stay' && stayFormDay !== null ? (
        <StayFormModal
          stay={null}
          days={days}
          currentDay={stayFormDay}
          defaultCurrency={defaultCurrency}
          onSubmit={submitStay}
          onClose={() => setForm(null)}
        />
      ) : null}
      {form?.kind === 'transport' && transportFormDay !== null ? (
        <TransportFormModal
          item={null}
          detail={null}
          days={days}
          destinations={destinationCities}
          currentDay={transportFormDay}
          defaultCurrency={defaultCurrency}
          onSubmit={submitTransport}
          onClose={() => setForm(null)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
