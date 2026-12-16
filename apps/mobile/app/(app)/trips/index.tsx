import { useCallback, useEffect, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { Compass, Plus, UserRound } from 'lucide-react-native';

import { SyncIndicator } from '@/features/sync/SyncIndicator';
import { useSync } from '@/features/sync/SyncProvider';
import { TripCard } from '@/features/trips/components/TripCard';
import { useTrips, type TripListItem } from '@/features/trips/use-trips';
import { EmptyState, ErrorState, PageHeader, Skeleton, useTheme } from '@/ui';

function keyOf(trip: TripListItem): string {
  return trip.id;
}

export default function TripListScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { trips, loading, error, refresh } = useTrips();
  const { syncStatus, triggerSync } = useSync();
  const [pulling, setPulling] = useState(false);

  useEffect(() => {
    if (pulling && syncStatus !== 'syncing') {
      setPulling(false);
    }
  }, [pulling, syncStatus]);

  const openTrip = useCallback(
    (tripId: string) => router.push(`/trips/${tripId}/overview`),
    [router],
  );
  const createTrip = useCallback(() => router.push('/trips/create'), [router]);
  const openProfile = useCallback(() => router.push('/profile'), [router]);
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
      <View style={{ gap: theme.space.md, padding: theme.space.lg }}>
        <Skeleton shape="rect" height={112} />
        <Skeleton shape="rect" height={112} />
        <Skeleton shape="rect" height={112} />
      </View>
    );
  } else if (error !== null) {
    body = (
      <View style={{ padding: theme.space.lg }}>
        <ErrorState
          title="Seyahatler açılamadı"
          message="Cihazdaki seyahatler okunurken bir sorun oluştu."
          onRetry={refresh}
        />
      </View>
    );
  } else {
    body = (
      <FlatList
        data={trips}
        keyExtractor={keyOf}
        renderItem={renderItem}
        refreshing={pulling}
        onRefresh={onRefresh}
        contentContainerStyle={[styles.list, { gap: theme.space.md, padding: theme.space.lg }]}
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
    <View style={[styles.root, { backgroundColor: theme.color.surfaceRaised }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <PageHeader
        title="Seyahatlerim"
        showBack={false}
        leftIcon={UserRound}
        onLeftPress={openProfile}
        leftLabel="Profil"
        rightIcon={Plus}
        onRightPress={createTrip}
        rightLabel="Yeni seyahat"
      />
      <SyncIndicator />
      {body}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  list: {
    flexGrow: 1,
  },
});
