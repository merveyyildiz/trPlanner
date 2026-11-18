import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useGlobalSearchParams, useRouter } from 'expo-router';
import { MapPin, SearchX } from 'lucide-react-native';

import { useDb } from '@/features/data/DatabaseProvider';
import { SyncIndicator } from '@/features/sync/SyncIndicator';
import { statusIcon, statusOf } from '@/features/trips/components/TripCard';
import {
  dayCountLabel,
  destinationCountLabel,
  formatDateRange,
  statusLabel,
} from '@/features/trips/format';
import { deleteTrip } from '@/features/trips/trip-operations';
import { useTripDetail } from '@/features/trips/use-trips';
import {
  Banner,
  Button,
  Card,
  Chip,
  Divider,
  EmptyState,
  ErrorState,
  ListRow,
  PageHeader,
  Screen,
  Sheet,
  Skeleton,
  Text,
  useTheme,
} from '@/ui';

export default function OverviewScreen() {
  const { tripId } = useGlobalSearchParams<{ tripId: string }>();
  const router = useRouter();
  const theme = useTheme();
  const db = useDb();
  const { trip, destinations, days, loading, error, refresh } = useTripDetail(tripId);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  if (loading) {
    return (
      <View style={styles.root}>
        <PageHeader title="..." subtitle="Genel Bakış" onBack={() => router.push('/trips')} />
        <Screen edges={['left', 'right']}>
          <Skeleton shape="rect" width="70%" height={32} />
          <Skeleton shape="text" lines={2} />
          <Skeleton shape="rect" height={96} />
        </Screen>
      </View>
    );
  }
  if (error !== null) {
    return (
      <View style={styles.root}>
        <PageHeader title="Hata" subtitle="Genel Bakış" onBack={() => router.push('/trips')} />
        <Screen edges={['left', 'right']}>
          <ErrorState message="Seyahat cihazdan okunamadı." onRetry={refresh} />
        </Screen>
      </View>
    );
  }
  if (trip === null) {
    return (
      <View style={styles.root}>
        <PageHeader title="Bulunamadı" onBack={() => router.push('/trips')} />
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

  const status = statusOf(trip);

  const confirmDelete = async (): Promise<void> => {
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteTrip(db, trip.id);
      setConfirmingDelete(false);
      router.replace('/trips');
    } catch {
      setDeleteError('Seyahat silinemedi. Lütfen tekrar dene.');
      setDeleting(false);
    }
  };

  return (
    <View style={styles.root}>
      <PageHeader title={trip.name} subtitle="Genel Bakış" onBack={() => router.push('/trips')} />
      <Screen scroll edges={['left', 'right', 'bottom']}>
        <View style={{ gap: theme.space.sm }}>
          <Text variant="bodyLarge" tone="textMuted">
            {formatDateRange(trip.start_date, trip.end_date)}
          </Text>
          <Chip label={statusLabel(status)} icon={statusIcon(status)} />
        </View>

        <SyncIndicator />

        <Card>
          <View style={styles.stats}>
            <View style={styles.stat}>
              <Text variant="displaySmall">{days.length}</Text>
              <Text variant="labelMedium" tone="textMuted">
                {dayCountLabel(days.length)}
              </Text>
            </View>
            <View style={styles.stat}>
              <Text variant="displaySmall">{destinations.length}</Text>
              <Text variant="labelMedium" tone="textMuted">
                {destinationCountLabel(destinations.length)}
              </Text>
            </View>
          </View>
        </Card>

        {destinations.length > 0 ? (
          <View>
            <Text variant="titleMedium" accessibilityRole="header">
              Destinasyonlar
            </Text>
            {destinations.map((destination, index) => (
              <View key={destination.id}>
                {index > 0 ? <Divider /> : null}
                <ListRow
                  icon={MapPin}
                  title={destination.name}
                  subtitle={destination.country_code ?? destination.timezone}
                />
              </View>
            ))}
          </View>
        ) : null}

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
            {`"${trip.name}" ve içindeki tüm günler ve destinasyonlar silinecek.`}
          </Text>
          {deleteError !== null ? <Banner variant="error" message={deleteError} /> : null}
          <Button label="Evet, sil" onPress={() => void confirmDelete()} loading={deleting} />
          <Button label="Vazgeç" variant="ghost" onPress={() => setConfirmingDelete(false)} />
        </Sheet>
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#ffffff',
  },
  stats: {
    flexDirection: 'row',
  },
  stat: {
    flex: 1,
    alignItems: 'flex-start',
  },
});
