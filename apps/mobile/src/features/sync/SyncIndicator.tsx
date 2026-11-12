import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { CircleCheck, CloudUpload, TriangleAlert, type LucideIcon } from 'lucide-react-native';

import { Text, useTheme } from '@/ui';
import { PressableScale } from '@/ui/components/PressableScale';

import { formatRelativeTime } from './relative-time';
import { useSync } from './SyncProvider';

const ICON_SIZE = 16;
const TICK_MS = 30_000;

type Tone = 'textMuted' | 'warning' | 'danger';

type Presentation = {
  label: string;
  hint?: string;
  icon: LucideIcon | null;
  tone: Tone;
  // Tapping retries or pushes right away, so everything except the passive states is tappable.
  tappable: boolean;
};

export function SyncIndicator() {
  const theme = useTheme();
  const { syncStatus, lastSyncAt, pendingCount, conflictCount, errorMessage, triggerSync } =
    useSync();
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), TICK_MS);
    return () => clearInterval(timer);
  }, []);

  let view: Presentation;
  if (syncStatus === 'syncing') {
    view = { label: 'Eşitleniyor…', icon: null, tone: 'textMuted', tappable: false };
  } else if (syncStatus === 'error') {
    view = {
      label: `${errorMessage ?? 'Eşitlenemedi.'} Tekrar dene`,
      hint: 'Eşitlemeyi yeniden dener',
      icon: TriangleAlert,
      tone: 'danger',
      tappable: true,
    };
  } else if (pendingCount > 0) {
    const conflicts = conflictCount > 0 ? `, ${conflictCount} çakışma` : '';
    view = {
      label: `${pendingCount} değişiklik bekliyor${conflicts}`,
      hint: 'Şimdi eşitlemek için dokun',
      icon: CloudUpload,
      tone: 'warning',
      tappable: true,
    };
  } else {
    view = {
      label:
        lastSyncAt === null
          ? 'Henüz eşitlenmedi'
          : `Son eşitleme: ${formatRelativeTime(lastSyncAt, now)}`,
      hint: 'Şimdi eşitlemek için dokun',
      icon: CircleCheck,
      tone: 'textMuted',
      tappable: true,
    };
  }

  const Icon = view.icon;
  const content = (
    <>
      {syncStatus === 'syncing' ? (
        <ActivityIndicator size="small" color={theme.color.textMuted} />
      ) : Icon !== null ? (
        <Icon size={ICON_SIZE} color={theme.color[view.tone]} strokeWidth={2} />
      ) : null}
      <Text variant="labelMedium" tone={view.tone} style={styles.label}>
        {view.label}
      </Text>
    </>
  );
  const rowStyle = { minHeight: theme.minTouchTarget, gap: theme.space.sm };

  if (!view.tappable) {
    return (
      <View
        accessible
        accessibilityLabel={view.label}
        accessibilityLiveRegion="polite"
        style={[styles.row, rowStyle]}
      >
        {content}
      </View>
    );
  }

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={view.label}
      accessibilityHint={view.hint}
      onPress={triggerSync}
      style={[styles.row, rowStyle]}
    >
      {content}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  label: {
    flexShrink: 1,
  },
});
