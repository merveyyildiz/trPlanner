import { Stack } from 'expo-router';

import { useStackScreenOptions } from '@/ui/navigation';

// Wraps the tab group plus screens that sit on top of the tabs (item detail, settings).
export default function TripLayout() {
  const options = useStackScreenOptions();
  return (
    <Stack screenOptions={options}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="[itemId]" options={{ presentation: 'modal', title: 'Item' }} />
      <Stack.Screen name="settings" options={{ title: 'Trip settings' }} />
    </Stack>
  );
}
