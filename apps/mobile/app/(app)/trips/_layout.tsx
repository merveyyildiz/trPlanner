import { Stack } from 'expo-router';

import { useStackScreenOptions } from '@/ui/navigation';

export default function TripsLayout() {
  const options = useStackScreenOptions();
  return (
    <Stack screenOptions={options}>
      <Stack.Screen name="index" options={{ title: 'Seyahatlerim' }} />
      <Stack.Screen name="create" options={{ presentation: 'modal', title: 'Yeni seyahat' }} />
      <Stack.Screen name="[tripId]" options={{ headerShown: false }} />
    </Stack>
  );
}
