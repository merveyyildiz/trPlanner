import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Platform, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AuthProvider, useAuth } from '@/features/auth/AuthProvider';
import { ThemeProvider, ToastProvider, useFonts, useTheme } from '@/ui';

function ThemedRoot() {
  const theme = useTheme();
  const auth = useAuth();
  return (
    <>
      <StatusBar style={theme.scheme === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.color.bg } }}
      >
        <Stack.Screen name="index" />
        {/* Temporary ADR 0011 spike: outside the auth guard so a release build can open it via deep link without an API. */}
        <Stack.Screen name="drag-spike" options={{ headerShown: true, title: 'Drag spike' }} />
        {/* Guards make login/logout swap the stack without manual navigation calls. */}
        <Stack.Protected guard={auth.status === 'authenticated'}>
          <Stack.Screen name="(app)" />
        </Stack.Protected>
        <Stack.Protected guard={auth.status === 'unauthenticated'}>
          <Stack.Screen name="(auth)" />
        </Stack.Protected>
      </Stack>
    </>
  );
}

// Native-only providers that crash on web.
function NativeProviders({ children }: { children: React.ReactNode }) {
  if (Platform.OS === 'web') {
    return <>{children}</>;
  }

  const { GestureHandlerRootView } = require('react-native-gesture-handler');

  const { BottomSheetModalProvider } = require('@gorhom/bottom-sheet');

  return (
    <GestureHandlerRootView style={styles.fill}>
      <BottomSheetModalProvider>{children}</BottomSheetModalProvider>
    </GestureHandlerRootView>
  );
}

export default function RootLayout() {
  const fonts = useFonts();

  if (!fonts.ready) {
    return null;
  }

  return (
    <SafeAreaProvider>
      <View style={styles.fill}>
        <NativeProviders>
          <ThemeProvider>
            <AuthProvider>
              <ToastProvider>
                <ThemedRoot />
              </ToastProvider>
            </AuthProvider>
          </ThemeProvider>
        </NativeProviders>
      </View>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
});
