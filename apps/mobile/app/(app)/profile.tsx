import { Alert, Platform } from 'react-native';

import { useAuth } from '@/features/auth/AuthProvider';
import { usePendingChanges } from '@/features/auth/usePendingChanges';
import { Banner, Button, Card, Screen, Skeleton, Text, useTheme } from '@/ui';

export default function ProfileScreen() {
  const auth = useAuth();
  const theme = useTheme();
  const pending = usePendingChanges();

  if (auth.status === 'loading') {
    return (
      <Screen edges={['left', 'right', 'bottom']}>
        <Skeleton shape="rect" height={96} />
      </Screen>
    );
  }
  if (auth.status === 'unauthenticated') {
    // The auth guard is already navigating away; render nothing in the meantime.
    return null;
  }

  const { user, logout } = auth;

  const confirmLogout = (): void => {
    if (!pending.hasPending) {
      void logout();
      return;
    }
    const message = `${pending.count} change${pending.count === 1 ? '' : 's'} have not synced yet and will be lost if you log out.`;
    if (Platform.OS === 'web') {
      // Alert.alert has no button support on web.
      if (window.confirm(message)) {
        void logout();
      }
      return;
    }
    Alert.alert('Log out with unsynced changes?', message, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Log out anyway', style: 'destructive', onPress: () => void logout() },
    ]);
  };

  return (
    <Screen scroll edges={['left', 'right', 'bottom']}>
      {pending.hasPending ? (
        <Banner variant="warning" message="Some changes have not synced yet." />
      ) : null}
      <Card>
        <Text variant="labelLarge" tone="textMuted">
          Name
        </Text>
        <Text variant="bodyLarge" style={{ marginBottom: theme.space.md }}>
          {user.displayName}
        </Text>
        <Text variant="labelLarge" tone="textMuted">
          Email
        </Text>
        <Text variant="bodyLarge">{user.email}</Text>
      </Card>
      <Button label="Log out" variant="secondary" onPress={confirmLogout} />
    </Screen>
  );
}
