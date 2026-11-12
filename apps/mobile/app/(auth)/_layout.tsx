import { Stack } from 'expo-router';

import { useStackScreenOptions } from '@/ui/navigation';

export default function AuthLayout() {
  const options = useStackScreenOptions();
  return (
    <Stack screenOptions={options}>
      <Stack.Screen name="login" options={{ title: 'Log in', headerShown: false }} />
      <Stack.Screen name="register" options={{ title: 'Create account', headerShown: false }} />
      <Stack.Screen name="forgot-password" options={{ title: 'Reset password' }} />
      <Stack.Screen name="reset-password" options={{ title: 'Enter reset code' }} />
    </Stack>
  );
}
