import { Stack } from 'expo-router';

import { useStackScreenOptions } from '@/ui/navigation';

export default function DaysLayout() {
  const options = useStackScreenOptions();
  return (
    <Stack screenOptions={options}>
      <Stack.Screen name="index" options={{ title: 'Days' }} />
      <Stack.Screen name="[dayId]" options={{ title: 'Day' }} />
    </Stack>
  );
}
