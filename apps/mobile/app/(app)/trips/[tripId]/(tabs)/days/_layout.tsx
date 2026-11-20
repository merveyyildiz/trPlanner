import { Stack } from 'expo-router';

import { useStackScreenOptions } from '@/ui/navigation';

export default function DaysLayout() {
  const options = useStackScreenOptions();
  return (
    <Stack screenOptions={{ ...options, headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="ideas" />
      <Stack.Screen name="[dayId]" />
    </Stack>
  );
}
