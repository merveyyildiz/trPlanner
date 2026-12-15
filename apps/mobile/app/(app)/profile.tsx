import { Alert, Platform, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Bug } from 'lucide-react-native';

import { useAuth } from '@/features/auth/AuthProvider';
import { usePendingChanges } from '@/features/auth/usePendingChanges';
import { useDb } from '@/features/data/DatabaseProvider';
import { isDevToolsEnabled } from '@/features/dev/dev-tools';
import { getOutboxCount } from '@/features/trips/outbox-repository';
import {
  Banner,
  Button,
  Card,
  Chip,
  ListRow,
  Screen,
  Skeleton,
  Text,
  useTheme,
  useThemePreference,
  type ThemePreference,
} from '@/ui';

const THEME_OPTIONS: readonly { value: ThemePreference; label: string }[] = [
  { value: 'system', label: 'Sistem' },
  { value: 'light', label: 'Açık' },
  { value: 'dark', label: 'Koyu' },
];

export default function ProfileScreen() {
  const auth = useAuth();
  const db = useDb();
  const router = useRouter();
  const theme = useTheme();
  const themePreference = useThemePreference();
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

  // Logging out never touches the outbox: unsent edits stay on the device until the next sign-in.
  const confirmLogout = async (): Promise<void> => {
    // Read SQLite directly rather than the cached context count, which can lag a just-made edit.
    let count = pending.count;
    try {
      count = await getOutboxCount(db);
    } catch {
      // Fall back to the cached count; a failed read must not block logging out.
    }
    if (count === 0) {
      void logout();
      return;
    }
    const title = 'Eşitlenmemiş değişiklikler var';
    const message = `${count} değişiklik henüz sunucuya gönderilmedi. Çıkış yaparsan bu cihazda kalır ama giriş yapana kadar eşitlenmez.`;
    if (Platform.OS === 'web') {
      // Alert.alert has no button support on web.
      if (window.confirm(`${title}\n\n${message}`)) {
        void logout();
      }
      return;
    }
    Alert.alert(title, message, [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Yine de çık', style: 'destructive', onPress: () => void logout() },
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
      <Card>
        <Text variant="labelLarge" tone="textMuted" style={{ marginBottom: theme.space.sm }}>
          Tema
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.space.sm }}>
          {THEME_OPTIONS.map((option) => (
            <Chip
              key={option.value}
              label={option.label}
              selected={themePreference.preference === option.value}
              onPress={() => themePreference.setPreference(option.value)}
            />
          ))}
        </View>
      </Card>
      {__DEV__ ? (
        <ListRow
          title="Sync Debug"
          subtitle="Outbox, cursor ve eşitleme durumu"
          icon={Bug}
          onPress={() => router.push('/dev/sync-debug')}
          accessibilityHint="Geliştirici eşitleme ekranını açar"
        />
      ) : null}
      {isDevToolsEnabled() ? (
        <ListRow
          title="Bildirim Debug"
          subtitle="Planlı bildirimler ve izin durumu"
          icon={Bug}
          onPress={() => router.push('/dev/notifications-debug')}
          accessibilityHint="Geliştirici bildirim ekranını açar"
        />
      ) : null}
      {__DEV__ ? (
        <ListRow
          title="Drag spike"
          subtitle="Sürükle-bırak: reorderable-list ve özel uygulama"
          icon={Bug}
          onPress={() => router.push('/drag-spike')}
          accessibilityHint="Geliştirici sürükle-bırak deneme ekranını açar"
        />
      ) : null}
      <Button label="Çıkış yap" variant="secondary" onPress={() => void confirmLogout()} />
    </Screen>
  );
}
