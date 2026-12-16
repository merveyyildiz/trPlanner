import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, ScrollView, StyleSheet, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Compass, Plus, UserRound } from 'lucide-react-native';

import { SyncIndicator } from '@/features/sync/SyncIndicator';
import { useSync } from '@/features/sync/SyncProvider';
import { TripCard } from '@/features/trips/components/TripCard';
import { useTrips, type TripListItem } from '@/features/trips/use-trips';
import { BRAND_ORANGE } from '@/features/itinerary/brand';
import { filterTrips, TRIP_FILTERS, type TripFilter } from '@/features/trips/trip-card-model';
import {
  EmptyState,
  ErrorState,
  PressableScale,
  Skeleton,
  Text,
  useTheme,
  withOpacity,
} from '@/ui';

function keyOf(trip: TripListItem): string {
  return trip.id;
}

export default function TripListScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { trips, loading, error, refresh } = useTrips();
  const { syncStatus, triggerSync } = useSync();
  const insets = useSafeAreaInsets();
  const [pulling, setPulling] = useState(false);
  const [filter, setFilter] = useState<TripFilter>('all');
  const visible = useMemo(() => filterTrips(trips, filter), [trips, filter]);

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
        style={styles.listBox}
        data={visible}
        keyExtractor={keyOf}
        renderItem={renderItem}
        refreshing={pulling}
        onRefresh={onRefresh}
        contentContainerStyle={[
          styles.list,
          {
            gap: theme.space.md,
            padding: theme.space.lg,
            // Edge-to-edge Android draws under the system navigation bar.
            paddingBottom: theme.space.lg + insets.bottom,
          },
        ]}
        ListEmptyComponent={
          trips.length > 0 ? (
            <EmptyState
              icon={Compass}
              title="Bu filtrede seyahat yok"
              description="Başka bir filtre seç ya da Tümü'ne dön."
              action={{ label: 'Tümünü göster', onPress: () => setFilter('all') }}
            />
          ) : (
            <EmptyState
              icon={Compass}
              title="Henüz bir seyahat yok"
              description="İlk seyahatini oluştur; günleri ve yerleri sonra ekleyebilirsin."
              action={{ label: 'Seyahat oluştur', onPress: createTrip }}
            />
          )
        }
      />
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: theme.color.surfaceRaised }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View
        style={[
          styles.header,
          { paddingTop: insets.top + theme.space.md, paddingHorizontal: theme.space.lg },
        ]}
      >
        <Text variant="displayMedium" accessibilityRole="header" style={styles.flex}>
          Seyahatlerim
        </Text>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="Profil"
          onPress={openProfile}
          style={[
            styles.round,
            { borderColor: withOpacity(BRAND_ORANGE, 0.35), borderRadius: theme.radius.full },
          ]}
        >
          <UserRound size={20} color={theme.color.text} />
        </PressableScale>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="Yeni seyahat"
          onPress={createTrip}
          style={[
            styles.newPill,
            {
              backgroundColor: BRAND_ORANGE,
              borderRadius: theme.radius.full,
              minHeight: theme.minTouchTarget,
            },
          ]}
        >
          <Plus size={18} color={theme.color.accentText} />
          <Text variant="labelLarge" tone="accentText">
            Yeni
          </Text>
        </PressableScale>
      </View>
      {trips.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          accessibilityRole="tablist"
          style={[styles.filters, { height: theme.minTouchTarget + theme.space.xs * 2 }]}
          contentContainerStyle={{
            paddingHorizontal: theme.space.lg,
            paddingVertical: theme.space.xs,
            gap: theme.space.sm,
            alignItems: 'center',
          }}
        >
          {TRIP_FILTERS.map(({ key, label }) => {
            const selected = filter === key;
            return (
              <PressableScale
                key={key}
                accessibilityRole="tab"
                accessibilityLabel={label}
                accessibilityState={{ selected }}
                onPress={() => setFilter(key)}
                style={[
                  styles.filterChip,
                  {
                    minHeight: theme.minTouchTarget,
                    borderRadius: theme.radius.full,
                    backgroundColor: selected ? BRAND_ORANGE : theme.color.surfaceRaised,
                    borderColor: selected ? BRAND_ORANGE : withOpacity(BRAND_ORANGE, 0.35),
                  },
                ]}
              >
                <Text
                  variant="labelLarge"
                  style={{ color: selected ? theme.color.accentText : theme.color.text }}
                >
                  {label}
                </Text>
              </PressableScale>
            );
          })}
        </ScrollView>
      ) : null}
      <SyncIndicator />
      {body}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  flex: { flex: 1 },
  // minHeight 0 lets the list shrink to the space under the header and scroll (web needs it).
  listBox: { flex: 1, minHeight: 0 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingBottom: 12 },
  round: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  newPill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 18 },
  filters: { flexGrow: 0, flexShrink: 0 },
  filterChip: {
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  list: {
    flexGrow: 1,
  },
});
