import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { CircleCheck, CloudUpload, TriangleAlert, type LucideIcon } from 'lucide-react-native';

import { Text, useTheme } from '@/ui';
import { PressableScale } from '@/ui/components/PressableScale';

import type { ConflictGroup } from './conflict-labels';
import { ConflictDetailSheet } from './ConflictDetailSheet';
import { ConflictListSheet } from './ConflictListSheet';
import { formatRelativeTime } from './relative-time';
import { useSync } from './SyncProvider';

const ICON_SIZE = 16;
const TICK_MS = 30_000;

type SheetView = { kind: 'closed' } | { kind: 'list' } | { kind: 'detail'; group: ConflictGroup };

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
  const {
    syncStatus,
    lastSyncAt,
    pendingCount,
    conflictCount,
    conflicts,
    errorMessage,
    triggerSync,
  } = useSync();
  const [now, setNow] = useState(() => new Date());
  // One view state so list and detail sheets are never open together and a late dismiss event of
  // the sheet we just left cannot close the one we switched to.
  const [sheet, setSheet] = useState<SheetView>({ kind: 'closed' });

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), TICK_MS);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    // Everything resolved: leave the list instead of showing an empty sheet.
    if (sheet.kind === 'list' && conflicts.length === 0) {
      setSheet({ kind: 'closed' });
    }
  }, [sheet.kind, conflicts.length]);

  let view: Presentation;
  let onPress = triggerSync;
  if (syncStatus === 'syncing') {
    view = { label: 'Eşitleniyor…', icon: null, tone: 'textMuted', tappable: false };
  } else if (conflictCount > 0 && conflicts.length > 0) {
    view = {
      label: `${conflictCount} çakışma var — çöz`,
      hint: 'Çakışan kayıtları görmek için dokun',
      icon: TriangleAlert,
      tone: 'warning',
      tappable: true,
    };
    onPress = () => setSheet({ kind: 'list' });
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

  const sheets = (
    <>
      <ConflictListSheet
        visible={sheet.kind === 'list'}
        onDismiss={() => setSheet((s) => (s.kind === 'list' ? { kind: 'closed' } : s))}
        conflicts={conflicts}
        onSelect={(group) => setSheet({ kind: 'detail', group })}
      />
      <ConflictDetailSheet
        visible={sheet.kind === 'detail'}
        onDismiss={() => setSheet((s) => (s.kind === 'detail' ? { kind: 'closed' } : s))}
        group={sheet.kind === 'detail' ? sheet.group : null}
        onResolved={() => setSheet({ kind: 'list' })}
      />
    </>
  );

  if (!view.tappable) {
    return (
      <>
        <View
          accessible
          accessibilityLabel={view.label}
          accessibilityLiveRegion="polite"
          style={[styles.row, rowStyle]}
        >
          {content}
        </View>
        {sheets}
      </>
    );
  }

  return (
    <>
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={view.label}
        accessibilityHint={view.hint}
        onPress={onPress}
        style={[styles.row, rowStyle]}
      >
        {content}
      </PressableScale>
      {sheets}
    </>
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
