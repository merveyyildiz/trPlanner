import { StyleSheet, View } from 'react-native';
import { useGlobalSearchParams, useRouter } from 'expo-router';

import { useTripDetail } from '@/features/trips/use-trips';
import { PageHeader, Text, useTheme } from '@/ui';

export default function PlacesScreen() {
  const { tripId } = useGlobalSearchParams<{ tripId: string }>();
  const router = useRouter();
  const { trip } = useTripDetail(tripId);
  const theme = useTheme();

  return (
    <View style={[styles.root, { backgroundColor: theme.color.surfaceRaised }]}>
      <PageHeader
        title={trip?.name ?? 'Seyahat'}
        subtitle="Yerler"
        onBack={() => router.push('/trips')}
      />
      <View style={styles.content}>
        <Text variant="bodyMedium" tone="textMuted">
          Yerler yakında burada görünecek.
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  content: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
});
