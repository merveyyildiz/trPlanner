import { useCallback, useMemo } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { CalendarOff } from 'lucide-react-native';

import { formatDate, formatWeekday } from '@/features/trips/format';
import type { TripDay } from '@/features/trips/trip-types';
import { useTripDetail } from '@/features/trips/use-trips';
import { Divider, EmptyState, ErrorState, ListRow, Screen, Skeleton, useTheme } from '@/ui';

type DayRowModel = { day: TripDay; title: string; subtitle: string };

function keyOf(item: DayRowModel): string {
  return item.day.id;
}

export default function DayListScreen() {
  const { tripId } = useLocalSearchParams<{ tripId: string }>();
  const router = useRouter();
  const theme = useTheme();
  const { trip, destinations, days, loading, error, refresh } = useTripDetail(tripId);

  const rows = useMemo<DayRowModel[]>(() => {
    const destinationNames = new Map(destinations.map((d) => [d.id, d.name]));
    return days.map((day, index) => {
      const destination =
        day.destination_id !== null ? destinationNames.get(day.destination_id) : undefined;
      const date = `${formatDate(day.date)}, ${formatWeekday(day.date)}`;
      return {
        day,
        title: day.title !== null ? `Gün ${index + 1} · ${day.title}` : `Gün ${index + 1}`,
        subtitle: destination !== undefined ? `${date} · ${destination}` : date,
      };
    });
  }, [days, destinations]);

  const openDay = useCallback(
    (dayId: string) => router.push(`/trips/${tripId}/days/${dayId}`),
    [router, tripId],
  );

  const renderItem = useCallback(
    ({ item }: { item: DayRowModel }) => (
      <ListRow title={item.title} subtitle={item.subtitle} onPress={() => openDay(item.day.id)} />
    ),
    [openDay],
  );

  if (loading) {
    return (
      <Screen title="Günler" edges={['top', 'left', 'right']}>
        <View style={{ gap: theme.space.md }}>
          <Skeleton shape="rect" height={56} />
          <Skeleton shape="rect" height={56} />
          <Skeleton shape="rect" height={56} />
        </View>
      </Screen>
    );
  }
  if (error !== null) {
    return (
      <Screen title="Günler" edges={['top', 'left', 'right']}>
        <ErrorState message="Günler cihazdan okunamadı." onRetry={refresh} />
      </Screen>
    );
  }

  return (
    <Screen title="Günler" edges={['top', 'left', 'right']}>
      <FlatList
        data={rows}
        keyExtractor={keyOf}
        renderItem={renderItem}
        ItemSeparatorComponent={Divider}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <EmptyState
            icon={CalendarOff}
            title="Henüz gün yok"
            description={
              trip !== null && (trip.start_date === null || trip.end_date === null)
                ? 'Seyahate başlangıç ve bitiş tarihi ekleyince günler burada görünür.'
                : 'Bu seyahatin günleri henüz eşitlenmedi.'
            }
            action={
              trip !== null
                ? {
                    label: 'Tarihleri düzenle',
                    onPress: () => router.push(`/trips/create?tripId=${trip.id}`),
                  }
                : undefined
            }
          />
        }
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: {
    flexGrow: 1,
  },
});
