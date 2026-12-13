import { useState } from 'react';
import { View } from 'react-native';
import { Bug } from 'lucide-react-native';
import {
  DESIRED_NOTIFICATIONS_LIMIT,
  fromInstant,
  type IanaZone,
  type IsoInstant,
} from '@trplanner/shared';

import { useDbQuery } from '@/features/data/use-db-query';
import { notificationAdapter } from '@/features/reminders/notifications/notifications-adapter';
import { REMINDER_KEY_PREFIX } from '@/features/reminders/notifications/notifications-adapter.types';
import { useReminderPlatform } from '@/features/reminders/RemindersProvider';
import { getScheduledNotifications } from '@/features/reminders/scheduled-repository';
import { Button, Card, EmptyState, ErrorState, Screen, Skeleton, Text, useTheme } from '@/ui';

import { isDevToolsEnabled } from '../dev-tools';
import { classifyScheduled, skipReasonLabel, type ScheduledView } from './model';

function Field({ label, value }: { label: string; value: string }) {
  return (
    <View accessible accessibilityLabel={`${label}: ${value}`}>
      <Text variant="labelMedium" tone="textMuted">
        {label}
      </Text>
      <Text variant="bodyMedium">{value}</Text>
    </View>
  );
}

function deviceLocal(fireAt: string, zone: string): string {
  try {
    return fromInstant(fireAt as IsoInstant, zone as IanaZone).replace('T', ' ');
  } catch {
    return fireAt;
  }
}

function ScheduledRowView({ row, zone }: { row: ScheduledView; zone: string }) {
  return (
    <View
      accessible
      accessibilityLabel={`${row.title}. ${row.flag ?? ''}`}
      style={{ gap: 2, paddingVertical: 6 }}
    >
      <Text variant="labelLarge">{row.title}</Text>
      <Text variant="bodySmall" tone="textMuted" style={{ fontVariant: ['tabular-nums'] }}>
        {`${deviceLocal(row.fireAt, zone)} · ${row.fireAt}`}
      </Text>
      <Text variant="bodySmall" tone="textMuted">
        {`reminder ${row.reminderId.slice(0, 8)} · key ${row.key.slice(0, 10)}`}
      </Text>
      {row.flag !== null ? (
        <Text variant="labelMedium" tone="danger">
          {row.flag}
        </Text>
      ) : null}
    </View>
  );
}

// Developer-only view of what the OS has scheduled against what the table believes (spec S7).
export function NotificationsDebugScreen() {
  const theme = useTheme();
  const platform = useReminderPlatform();
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);

  const snapshot = useDbQuery(
    async (database) => {
      const rows = await getScheduledNotifications(database);
      const os = platform.isSupported
        ? (await notificationAdapter.listScheduled()).map((entry) => entry.identifier)
        : [];
      return { rows, os: os.filter((identifier) => identifier.startsWith(REMINDER_KEY_PREFIX)) };
    },
    [platform.lastResult?.at, tick],
  );

  if (!isDevToolsEnabled()) {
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

  const run = async (action: () => Promise<void>): Promise<void> => {
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
      setTick((value) => value + 1);
    }
  };

  const result = platform.lastResult;
  const skipped = result?.skipped ?? [];
  const exact =
    platform.exactAlarm === 'not_applicable'
      ? '—'
      : platform.exactAlarm === 'granted'
        ? 'evet'
        : 'hayır';
  const classified =
    snapshot.data === null ? null : classifyScheduled(snapshot.data.rows, snapshot.data.os);

  const renderBody = () => {
    if (snapshot.loading) return <Skeleton shape="rect" height={120} />;
    if (snapshot.error !== null || classified === null) {
      return (
        <ErrorState
          title="Veri okunamadı"
          message="Yerel veritabanı okunurken bir sorun oluştu."
          onRetry={snapshot.refresh}
        />
      );
    }
    return (
      <>
        {platform.isSupported ? (
          <Card>
            <View style={{ gap: theme.space.sm }}>
              <Text variant="titleMedium" accessibilityRole="header">
                {`Planlı bildirimler (${classified.scheduled.length})`}
              </Text>
              {classified.scheduled.length === 0 ? (
                <Text variant="bodyMedium" tone="textMuted">
                  Planlı bildirim yok.
                </Text>
              ) : (
                classified.scheduled.map((row) => (
                  <ScheduledRowView key={row.key} row={row} zone={platform.deviceTimeZone} />
                ))
              )}
              {classified.unknownToTable.length > 0 ? (
                <View style={{ gap: theme.space.xs }}>
                  <Text variant="titleMedium" tone="danger" accessibilityRole="header">
                    Tabloda yok
                  </Text>
                  {classified.unknownToTable.map((key) => (
                    <Text key={key} variant="bodySmall">
                      {key.slice(0, 24)}
                    </Text>
                  ))}
                </View>
              ) : null}
            </View>
          </Card>
        ) : (
          <Text variant="bodyMedium" tone="textMuted">
            Web&apos;de bildirim planlanmaz.
          </Text>
        )}
      </>
    );
  };

  return (
    <Screen scroll edges={['left', 'right', 'bottom']}>
      <Card>
        <View style={{ gap: theme.space.md }}>
          <Text variant="titleMedium" accessibilityRole="header">
            Durum
          </Text>
          <Field label="İzin" value={platform.permission} />
          <Field label="Tam zamanlı alarm" value={exact} />
          <Field label="Cihaz saat dilimi" value={platform.deviceTimeZone} />
          <Field
            label="Planlı"
            value={`${snapshot.data?.rows.length ?? 0} / limit ${DESIRED_NOTIFICATIONS_LIMIT}`}
          />
          <Field
            label="Son uzlaştırma"
            value={result === null ? 'henüz yok' : new Date(result.at).toLocaleTimeString('tr-TR')}
          />
        </View>
      </Card>

      <Card>
        <View style={{ gap: theme.space.md }}>
          <Text variant="titleMedium" accessibilityRole="header">
            İşlemler
          </Text>
          <Button
            label="Şimdi uzlaştır"
            variant="secondary"
            loading={busy}
            onPress={() => void run(() => platform.reconcileNow())}
          />
          <Button
            label="10 sn sonra test bildirimi"
            variant="secondary"
            disabled={!platform.isSupported}
            onPress={() => void run(() => platform.scheduleTestNotification(10))}
          />
          <Button
            label="Tümünü iptal et"
            variant="secondary"
            disabled={!platform.isSupported}
            onPress={() => void run(() => notificationAdapter.cancelAll())}
          />
        </View>
      </Card>

      {renderBody()}

      {result !== null && result.status !== 'ok' && result.desired.length > 0 ? (
        <Card>
          <View style={{ gap: theme.space.sm }}>
            <Text variant="titleMedium" accessibilityRole="header">
              {`Hesaplanan, kurulmayan bildirimler (${result.desired.length})`}
            </Text>
            <Text variant="bodySmall" tone="textMuted">
              {result.status === 'unsupported'
                ? "Web'de bildirim planlanmaz; bunlar telefonda kurulacak."
                : 'Bildirim izni yok; izin verilince kurulacak.'}
            </Text>
            {result.desired.map((entry) => (
              <Text key={entry.key} variant="bodyMedium">
                {`${entry.title} · ${entry.fireAt}`}
              </Text>
            ))}
          </View>
        </Card>
      ) : null}

      <Card>
        <View style={{ gap: theme.space.sm }}>
          <Text variant="titleMedium" accessibilityRole="header">
            {`Planlanmayan hatırlatmalar (${skipped.length})`}
          </Text>
          {skipped.length === 0 ? (
            <Text variant="bodyMedium" tone="textMuted">
              Hepsi planlı ya da hatırlatma yok.
            </Text>
          ) : (
            skipped.map((skip) => (
              <Text key={skip.reminderId} variant="bodyMedium">
                {`${skip.reminderId.slice(0, 8)} · ${skipReasonLabel(skip.reason)}`}
              </Text>
            ))
          )}
        </View>
      </Card>
    </Screen>
  );
}
