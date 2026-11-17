import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { useGlobalSearchParams, useRouter } from 'expo-router';
import { CalendarOff } from 'lucide-react-native';

import { useTripDetail } from '@/features/trips/use-trips';
import { EmptyState, ErrorState, Screen, Skeleton, useTheme } from '@/ui';

export default function DayListScreen() {
  const { tripId } = useGlobalSearchParams<{ tripId: string }>();
  const router = useRouter();
  const theme = useTheme();
  const { trip, days, loading, error, refresh } = useTripDetail(tripId);
  const redirected = useRef(false);

  useEffect(() => {
    const firstDay = days[0];
    if (!loading && firstDay !== undefined && !redirected.current) {
      redirected.current = true;
      router.replace(`/trips/${tripId}/days/${firstDay.id}`);
    }
  }, [loading, days, tripId, router]);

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

  if (days.length > 0) {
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

  return (
    <Screen title="Günler" edges={['top', 'left', 'right']}>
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
    </Screen>
  );
}
