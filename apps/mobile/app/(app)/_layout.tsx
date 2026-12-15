import { Stack } from 'expo-router';

import { DatabaseProvider } from '@/features/data/DatabaseProvider';
import { ReminderUiProvider } from '@/features/reminders/components/ReminderUiProvider';
import { RemindersProvider } from '@/features/reminders/RemindersProvider';
import { SyncProvider } from '@/features/sync/SyncProvider';
import { useStackScreenOptions } from '@/ui/navigation';

// The guard in the root layout keeps signed-out users out of this group, so the database and the
// sync engine only ever exist for an authenticated session.
export default function AppLayout() {
  const options = useStackScreenOptions();
  return (
    <DatabaseProvider>
      <SyncProvider>
        <RemindersProvider>
          <ReminderUiProvider>
            <Stack screenOptions={options}>
              <Stack.Screen name="trips" options={{ headerShown: false }} />
              <Stack.Screen name="profile" options={{ title: 'Profil' }} />
              <Stack.Screen name="dev/gallery" options={{ title: 'Component gallery' }} />
              <Stack.Screen name="dev/sync-debug" options={{ title: 'Sync Debug' }} />
              <Stack.Screen name="dev/notifications-debug" options={{ title: 'Bildirim Debug' }} />
            </Stack>
          </ReminderUiProvider>
        </RemindersProvider>
      </SyncProvider>
    </DatabaseProvider>
  );
}
