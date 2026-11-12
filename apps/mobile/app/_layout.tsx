import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Platform, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ThemeProvider, useFonts, useTheme } from '@/ui';

function ThemedRoot() {
  const theme = useTheme();
  return (
    <>
      <StatusBar style={theme.scheme === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.color.bg } }}
      />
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
            <ThemedRoot />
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
