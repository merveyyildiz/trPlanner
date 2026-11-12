import { useCallback, useEffect, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { Compass, Plus, User } from 'lucide-react-native';

import { SyncIndicator } from '@/features/sync/SyncIndicator';
import { useSync } from '@/features/sync/SyncProvider';
import { TripCard } from '@/features/trips/components/TripCard';
import { useTrips, type TripListItem } from '@/features/trips/use-trips';
import { EmptyState, ErrorState, IconButton, Screen, Skeleton, useTheme } from '@/ui';

function keyOf(trip: TripListItem): string {
  return trip.id;
}

export default function TripListScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { trips, loading, error, refresh } = useTrips();
  const { syncStatus, triggerSync } = useSync();
  const [pulling, setPulling] = useState(false);

  // The pull indicator stays until the sync that the gesture started has finished.
  useEffect(() => {
    if (pulling && syncStatus !== 'syncing') {
      setPulling(false);
    }
  }, [pulling, syncStatus]);

  const openTrip = useCallback((tripId: string) => router.push(`/trips/${tripId}`), [router]);
  const createTrip = useCallback(() => router.push('/trips/create'), [router]);
  const onRefresh = useCallback(() => {
    setPulling(true);
    triggerSync();
  }, [triggerSync]);

  const renderItem = useCallback(
    ({ item }: { item: TripListItem }) => <TripCard trip={item} onPress={openTrip} />,
    [openTrip],
  );

  let body;
  if (loading) {
    body = (
      <View style={{ gap: theme.space.md }}>
        <Skeleton shape="rect" height={112} />
        <Skeleton shape="rect" height={112} />
        <Skeleton shape="rect" height={112} />
      </View>
    );
  } else if (error !== null) {
    body = (
      <ErrorState
        title="Seyahatler açılamadı"
        message="Cihazdaki seyahatler okunurken bir sorun oluştu."
        onRetry={refresh}
      />
    );
  } else {
    body = (
      <FlatList
        data={trips}
        keyExtractor={keyOf}
        renderItem={renderItem}
        refreshing={pulling}
        onRefresh={onRefresh}
        contentContainerStyle={[styles.list, { gap: theme.space.md }]}
        ListEmptyComponent={
          <EmptyState
            icon={Compass}
            title="Henüz bir seyahat yok"
            description="İlk seyahatini oluştur; günleri ve yerleri sonra ekleyebilirsin."
            action={{ label: 'Seyahat oluştur', onPress: createTrip }}
          />
        }
      />
    );
  }

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <Stack.Screen
        options={{
          title: 'Seyahatlerim',
          headerLeft: () => (
            <IconButton
              icon={User}
              label="Profil"
              onPress={() => router.push('/profile')}
              tone="accent"
            />
          ),
          headerRight: () => (
            <IconButton icon={Plus} label="Yeni seyahat" onPress={createTrip} tone="accent" />
          ),
        }}
      />
      <SyncIndicator />
      {body}
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: {
    flexGrow: 1,
  },
});
