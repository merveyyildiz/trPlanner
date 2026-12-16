import { Stack } from 'expo-router';

import { useStackScreenOptions } from '@/ui/navigation';

export default function AuthLayout() {
  const options = useStackScreenOptions();
  return (
    <Stack screenOptions={options}>
      <Stack.Screen name="login" options={{ title: 'Giriş yap', headerShown: false }} />
      <Stack.Screen name="register" options={{ title: 'Hesap oluştur', headerShown: false }} />
      <Stack.Screen
        name="forgot-password"
        options={{ title: 'Şifremi unuttum', headerShown: false }}
      />
      <Stack.Screen name="reset-password" options={{ title: 'Yeni şifre', headerShown: false }} />
    </Stack>
  );
}
