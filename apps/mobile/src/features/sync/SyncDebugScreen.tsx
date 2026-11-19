import { Alert, Platform, View } from 'react-native';
import { Bug } from 'lucide-react-native';

import { emitDataChanged } from '@/features/data/data-events';
import { useDb } from '@/features/data/DatabaseProvider';
import { useDbQuery } from '@/features/data/use-db-query';
import { clearOutbox, getOutboxEntries } from '@/features/trips/outbox-repository';
import { getCursor } from '@/features/trips/sync-meta-repository';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  ListRow,
  Screen,
  Skeleton,
  Text,
  useTheme,
} from '@/ui';

import { getConflictCount } from './conflict-repository';
import { useSync } from './SyncProvider';

const ID_PREVIEW_LENGTH = 8;

function shortId(id: string): string {
  return id.length > ID_PREVIEW_LENGTH ? `${id.slice(0, ID_PREVIEW_LENGTH)}…` : id;
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <View accessible accessibilityLabel={`${label}: ${value}`}>
      <Text variant="labelMedium" tone="textMuted">
        {label}
      </Text>
      <Text variant="bodyLarge">{value}</Text>
    </View>
  );
}

function confirmClear(onConfirm: () => void): void {
  const title = 'Outbox temizlensin mi?';
  const message = 'Gönderilmemiş tüm değişiklikler silinir. Bu işlem geri alınamaz.';
  if (Platform.OS === 'web') {
    // Alert.alert has no button support on web.
    if (window.confirm(`${title}\n\n${message}`)) {
      onConfirm();
    }
    return;
  }
  Alert.alert(title, message, [
    { text: 'Vazgeç', style: 'cancel' },
    { text: 'Temizle', style: 'destructive', onPress: onConfirm },
  ]);
}

// Developer-only view of sync internals. Rendered only in development builds.
export function SyncDebugScreen() {
  const theme = useTheme();
  const db = useDb();
  const sync = useSync();

  const snapshot = useDbQuery(
    async (database) => {
      const [entries, cursor, conflicts] = await Promise.all([
        getOutboxEntries(database),
        getCursor(database),
        getConflictCount(database),
      ]);
      return { entries, cursor, conflicts };
    },
    // Re-read when a sync run finishes, not only on local writes.
    [sync.syncStatus, sync.lastSyncAt],
  );

  if (!__DEV__) {
    return (
      <Screen edges={['left', 'right', 'bottom']}>
        <EmptyState
          icon={Bug}
          title="Yalnızca geliştirme sürümünde"
          description="Bu ekran üretimde kapalı."
        />
      </Screen>
    );
  }

  const handleClear = (): void => {
    confirmClear(() => {
      void clearOutbox(db).then(emitDataChanged);
    });
  };

  const renderBody = () => {
    if (snapshot.loading) {
      return <Skeleton shape="rect" height={160} />;
    }
    if (snapshot.error !== null || snapshot.data === null) {
      return (
        <ErrorState
          title="Veri okunamadı"
          message="Yerel veritabanı okunurken bir sorun oluştu."
          onRetry={snapshot.refresh}
        />
      );
    }
    const { entries, cursor, conflicts } = snapshot.data;
    return (
      <>
        <Card>
          <View style={{ gap: theme.space.md }}>
            <Text variant="titleMedium" accessibilityRole="header">
              Cursor
            </Text>
            <Field label="Pull cursor" value={String(cursor)} />
          </View>
        </Card>

        <Card>
          <View style={{ gap: theme.space.md }}>
            <Text variant="titleMedium" accessibilityRole="header">
              Outbox ({entries.length})
            </Text>
            {entries.length === 0 ? (
              <Text variant="bodyMedium" tone="textMuted">
                Bekleyen değişiklik yok.
              </Text>
            ) : (
              entries.map((entry) => (
                <ListRow
                  key={entry.id}
                  title={`${entry.entity} · ${shortId(entry.entity_id)} · ${entry.op}`}
                  subtitle={[
                    `base v${entry.base_version}`,
                    entry.created_at,
                    `retry ${entry.retry_count}`,
                    entry.last_error !== null ? `hata: ${entry.last_error}` : null,
                  ]
                    .filter((part): part is string => part !== null)
                    .join('\n')}
                />
              ))
            )}
          </View>
        </Card>

        <Card>
          <View style={{ gap: theme.space.md }}>
            <Text variant="titleMedium" accessibilityRole="header">
              Conflicts
            </Text>
            <Field label="Çözülmemiş çakışma" value={String(conflicts)} />
          </View>
        </Card>
      </>
    );
  };

  return (
    <Screen scroll edges={['left', 'right', 'bottom']}>
      <Card>
        <View style={{ gap: theme.space.md }}>
          <Text variant="titleMedium" accessibilityRole="header">
            Sync Status
          </Text>
          <Field label="Durum" value={sync.syncStatus} />
          <Field
            label="Son eşitleme"
            value={sync.lastSyncAt !== null ? sync.lastSyncAt.toISOString() : 'hiç'}
          />
          {sync.errorMessage !== null ? <Field label="Mesaj" value={sync.errorMessage} /> : null}
        </View>
      </Card>

      {renderBody()}

      <Card>
        <View style={{ gap: theme.space.md }}>
          <Text variant="titleMedium" accessibilityRole="header">
            Actions
          </Text>
          <Button
            label="Force Sync"
            onPress={sync.triggerSync}
            loading={sync.syncStatus === 'syncing'}
          />
          <Button label="Clear Outbox" variant="secondary" onPress={handleClear} />
        </View>
      </Card>
    </Screen>
  );
}
