import type { ReactNode } from 'react';
import { Platform } from 'react-native';
import { Stack } from 'expo-router';

import { DatabaseProvider } from '@/features/data/DatabaseProvider';
import { ReminderUiProvider } from '@/features/reminders/components/ReminderUiProvider';
import { RemindersProvider } from '@/features/reminders/RemindersProvider';
import { SyncProvider } from '@/features/sync/SyncProvider';
import { useStackScreenOptions } from '@/ui/navigation';

// Sheet content is rendered by the bottom-sheet portal host, so React context (database, toast,
// sync) only reaches it when the host sits BELOW those providers. Native only: crashes on web.
function SheetHost({ children }: { children: ReactNode }) {
  if (Platform.OS === 'web') {
    return <>{children}</>;
  }
  const { BottomSheetModalProvider } = require('@gorhom/bottom-sheet');
  return <BottomSheetModalProvider>{children}</BottomSheetModalProvider>;
}

// The guard in the root layout keeps signed-out users out of this group, so the database and the
// sync engine only ever exist for an authenticated session.
export default function AppLayout() {
  const options = useStackScreenOptions();
  return (
    <DatabaseProvider>
      <SyncProvider>
        <RemindersProvider>
          <ReminderUiProvider>
            <SheetHost>
              <Stack screenOptions={options}>
                <Stack.Screen name="trips" options={{ headerShown: false }} />
                <Stack.Screen name="profile" options={{ title: 'Profil' }} />
                <Stack.Screen name="dev/gallery" options={{ title: 'Component gallery' }} />
                <Stack.Screen name="dev/sync-debug" options={{ title: 'Sync Debug' }} />
                <Stack.Screen
                  name="dev/notifications-debug"
                  options={{ title: 'Bildirim Debug' }}
                />
              </Stack>
            </SheetHost>
          </ReminderUiProvider>
        </RemindersProvider>
      </SyncProvider>
    </DatabaseProvider>
  );
}
