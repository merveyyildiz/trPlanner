import { Stack } from 'expo-router';

import { useStackScreenOptions } from '@/ui/navigation';

// Auth guard goes here once sessions exist: redirect to /login when signed out.
export default function AppLayout() {
  const options = useStackScreenOptions();
  return (
    <Stack screenOptions={options}>
      <Stack.Screen name="trips" options={{ headerShown: false }} />
      <Stack.Screen name="profile" options={{ title: 'Profile' }} />
      <Stack.Screen name="dev/gallery" options={{ title: 'Component gallery' }} />
    </Stack>
  );
}
