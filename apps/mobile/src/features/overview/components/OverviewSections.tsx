import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { BedDouble, CalendarDays, Navigation, Plane, type LucideIcon } from 'lucide-react-native';

import { BRAND_ORANGE } from '@/features/itinerary/brand';
import { CopyRefButton } from '@/features/itinerary/components/CopyRefButton';
import { modeIcon } from '@/features/transport/components/mode-icons';
import { NoteCardList } from '@/features/notes/components/NoteCardList';
import { pinnedSourceLabel, PINNED_PREVIEW_LINES } from '@/features/notes/note-format';
import type { PinnedNote } from '@/features/notes/types';
import type { TripDay } from '@/features/trips/trip-types';
import {
  PressableScale,
  Text,
  kindIcon,
  kindIconColorKey,
  useTheme,
  withOpacity,
  type ItemKind,
} from '@/ui';
import { itemKinds } from '@/ui';

import {
  visibleDayRows,
  COLLAPSE_AFTER_DAYS,
  type DayRowModel,
  type HeaderModel,
  type NextRow,
  type NextSectionModel,
  type NightGapModel,
  type StayRowModel,
  type TodayShortcut,
  type TransportRowModel,
} from '../overview-model';
import { statusIcon } from '@/features/trips/components/TripCard';
import { statusLabel } from '@/features/trips/format';
import { AddRow, OverviewRow, Section } from './OverviewParts';

// Presentational sections of the trip overview. They receive view-models from overview-model.ts
// and callbacks from the screen; none of them reads the database or the clock itself.

function isItemKind(value: string): value is ItemKind {
  return (itemKinds as readonly string[]).includes(value);
}

// ---- header + today ---------------------------------------------------------------------

export type HeaderStat = { label: string; value: number };

export function HeaderBlock({
  header,
  progress = null,
  stats = [],
}: {
  header: HeaderModel;
  /** `3. gün` / `26 gün kaldı`, shown next to the status. */
  progress?: string | null;
  stats?: readonly HeaderStat[];
}) {
  const theme = useTheme();
  const StatusIcon = statusIcon(header.status);
  return (
    <View
      style={[
        styles.headerCard,
        {
          padding: theme.space.lg,
          gap: theme.space.md,
          borderRadius: 24,
          borderColor: withOpacity(BRAND_ORANGE, 0.3),
          backgroundColor: withOpacity(BRAND_ORANGE, 0.08),
        },
      ]}
    >
      <View style={styles.between}>
        <View
          style={[
            styles.statusPill,
            {
              borderRadius: theme.radius.full,
              backgroundColor: withOpacity(theme.color.teal, 0.16),
            },
          ]}
        >
          <StatusIcon size={12} color={theme.color.teal} />
          <Text variant="labelMedium" style={{ color: theme.color.teal }}>
            {statusLabel(header.status)}
          </Text>
          {progress === null ? null : (
            <Text variant="labelMedium" style={{ color: theme.color.teal }}>
              · {progress}
            </Text>
          )}
        </View>
        {header.destinationLine !== null ? (
          <Text variant="labelMedium" tone="textMuted" numberOfLines={1} style={styles.destination}>
            {header.destinationLine}
          </Text>
        ) : null}
      </View>
      <View style={[styles.inline, { gap: theme.space.sm }]}>
        <CalendarDays size={16} color={BRAND_ORANGE} />
        <Text variant="titleMedium" style={{ fontWeight: 700 }}>
          {header.dateRange} · {header.dayCountLabel}
        </Text>
      </View>
      {stats.length > 0 ? (
        <View
          style={[
            styles.stats,
            {
              gap: theme.space.sm,
              borderTopColor: withOpacity(BRAND_ORANGE, 0.2),
              paddingTop: theme.space.md,
            },
          ]}
        >
          {stats.map((stat) => (
            <View
              key={stat.label}
              accessible
              accessibilityLabel={`${stat.value} ${stat.label}`}
              style={[
                styles.stat,
                {
                  borderRadius: theme.radius.lg,
                  backgroundColor: theme.color.surfaceRaised,
                  borderColor: withOpacity(BRAND_ORANGE, 0.2),
                },
              ]}
            >
              <Text variant="titleLarge" style={{ color: theme.color.accent, fontWeight: 800 }}>
                {stat.value}
              </Text>
              <Text variant="labelSmall" tone="textMuted" numberOfLines={1}>
                {stat.label}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

export function TodayButton({
  shortcut,
  onPress,
}: {
  shortcut: TodayShortcut;
  onPress: (dayId: string) => void;
}) {
  const theme = useTheme();
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`Bugün, gün ${shortcut.dayNumber}`}
      accessibilityHint="Bugünün planını açar"
      onPress={() => onPress(shortcut.dayId)}
      style={[
        styles.today,
        {
          minHeight: 56,
          borderRadius: theme.radius.xl,
          backgroundColor: BRAND_ORANGE,
          paddingHorizontal: theme.space.lg,
        },
      ]}
    >
      <Text variant="labelLarge" tone="accentText">
        {shortcut.label}
      </Text>
      <Text variant="labelLarge" tone="accentText">
        →
      </Text>
    </PressableScale>
  );
}

// ---- next -------------------------------------------------------------------------------

function nextIcon(kind: string): LucideIcon {
  if (kind === 'stay_event') return BedDouble;
  return isItemKind(kind) ? kindIcon(kind) : CalendarDays;
}

function nextIconColor(theme: ReturnType<typeof useTheme>, kind: string): string {
  if (kind === 'stay_event') return theme.color.kindStayEvent;
  return isItemKind(kind) ? theme.color[kindIconColorKey(kind)] : theme.color.textMuted;
}

export type NextSectionViewProps = {
  model: NextSectionModel;
  error: boolean;
  onRetry: () => void;
  onOpenRow: (row: NextRow) => void;
  onOpenProgress: (dayId: string | null, itemId: string) => void;
};

export function NextSectionView({
  model,
  error,
  onRetry,
  onOpenRow,
  onOpenProgress,
}: NextSectionViewProps) {
  const theme = useTheme();
  return (
    <Section title="Sıradaki" error={error} onRetry={onRetry}>
      {model.kind === 'finished' ? (
        <Text variant="bodyMedium" tone="textMuted">
          {model.label}
        </Text>
      ) : (
        <View style={{ gap: theme.space.sm }}>
          {model.startsIn !== null ? (
            <Text variant="bodyMedium" tone="textMuted">
              {model.startsIn}
            </Text>
          ) : null}
          {model.inProgress.map((row) => (
            <OverviewRow
              key={row.key}
              icon={Navigation}
              iconColor={theme.color.kindTransport}
              title={row.label}
              accessibilityLabel={row.label}
              accessibilityHint="Ulaşım ayrıntılarını açar"
              onPress={() => onOpenProgress(row.dayId, row.itemId)}
            />
          ))}
          {model.rows.map((row) => (
            <OverviewRow
              key={row.key}
              icon={nextIcon(row.kind)}
              iconColor={nextIconColor(theme, row.kind)}
              title={row.title}
              subtitle={[`${row.dayLabel} ${row.time}`, row.zoneLabel, row.untilLabel]
                .filter((part): part is string => part !== null)
                .join(' · ')}
              accessibilityLabel={row.accessibilityLabel}
              accessibilityHint="Ayrıntıları gün ekranında açar"
              onPress={() => onOpenRow(row)}
              trailing={
                row.bookingRef === null ? undefined : <CopyRefButton value={row.bookingRef} />
              }
            />
          ))}
          {model.empty ? (
            <Text variant="bodyMedium" tone="textMuted">
              Kalan saatli plan yok.
            </Text>
          ) : null}
        </View>
      )}
    </Section>
  );
}

// ---- pinned notes -----------------------------------------------------------------------

export function PinnedNotesSection({
  pinned,
  days,
  error,
  onRetry,
}: {
  pinned: readonly PinnedNote[];
  days: readonly TripDay[];
  error: boolean;
  onRetry: () => void;
}) {
  if (pinned.length === 0 && !error) {
    return null;
  }
  const dayNumbers = new Map(days.map((day, index) => [day.date, index + 1]));
  return (
    <Section title="Sabitlenmiş notlar" error={error} onRetry={onRetry}>
      <NoteCardList
        previewLines={PINNED_PREVIEW_LINES}
        items={pinned.map((entry) => {
          const source = pinnedSourceLabel(entry, dayNumbers);
          return { note: entry.note, sourceLabel: source, contextLabel: source };
        })}
      />
    </Section>
  );
}

// ---- stays ------------------------------------------------------------------------------

export function StaysSection({
  rows,
  gaps,
  error,
  canAdd,
  onRetry,
  onOpen,
  onAdd,
}: {
  rows: readonly StayRowModel[];
  gaps: readonly NightGapModel[];
  error: boolean;
  canAdd: boolean;
  onRetry: () => void;
  onOpen: (row: StayRowModel) => void;
  onAdd: () => void;
}) {
  const theme = useTheme();
  return (
    <Section
      title="Konaklamalar"
      error={error}
      onRetry={onRetry}
      addLabel={canAdd ? 'Konaklama ekle' : undefined}
      onAdd={onAdd}
    >
      <View style={{ gap: theme.space.sm }}>
        {rows.length === 0 ? (
          <Text variant="bodyMedium" tone="textMuted">
            Henüz konaklama yok.
          </Text>
        ) : (
          rows.map((row) => (
            <OverviewRow
              key={row.id}
              icon={BedDouble}
              iconColor={theme.color.kindStayEvent}
              title={row.name}
              subtitle={row.dates}
              accessibilityLabel={`${row.name}, ${row.dates}`}
              accessibilityHint="Konaklama ayrıntılarını açar"
              onPress={() => onOpen(row)}
              trailing={
                row.bookingRef === null ? undefined : <CopyRefButton value={row.bookingRef} />
              }
            />
          ))
        )}
        {gaps.map((gap) => (
          <Text key={gap.from} variant="bodySmall" tone="textMuted">
            {gap.label}
          </Text>
        ))}
      </View>
    </Section>
  );
}

// ---- transport --------------------------------------------------------------------------

export function TransportSectionView({
  rows,
  error,
  canAdd,
  onRetry,
  onOpen,
  onAdd,
}: {
  rows: readonly TransportRowModel[];
  error: boolean;
  canAdd: boolean;
  onRetry: () => void;
  onOpen: (row: TransportRowModel) => void;
  onAdd: () => void;
}) {
  const theme = useTheme();
  return (
    <Section
      title="Ulaşım"
      error={error}
      onRetry={onRetry}
      addLabel={canAdd ? 'Ulaşım ekle' : undefined}
      onAdd={onAdd}
    >
      <View style={{ gap: theme.space.sm }}>
        {rows.length === 0 ? (
          <Text variant="bodyMedium" tone="textMuted">
            Henüz ulaşım yok.
          </Text>
        ) : (
          rows.map((row) => (
            <OverviewRow
              key={row.itemId}
              icon={modeIcon(row.mode)}
              iconColor={theme.color.kindTransport}
              title={row.route}
              subtitle={`${row.modeLabel} · ${row.when}`}
              accessibilityLabel={row.accessibilityLabel}
              accessibilityHint="Ulaşım ayrıntılarını açar"
              onPress={() => onOpen(row)}
              trailing={
                row.bookingRef === null ? undefined : <CopyRefButton value={row.bookingRef} />
              }
            />
          ))
        )}
      </View>
    </Section>
  );
}

// ---- days -------------------------------------------------------------------------------

export function DaysSection({
  rows,
  error,
  onRetry,
  onOpen,
}: {
  rows: readonly DayRowModel[];
  error: boolean;
  onRetry: () => void;
  onOpen: (dayId: string) => void;
}) {
  const theme = useTheme();
  const [expanded, setExpanded] = useState(false);
  const visible = visibleDayRows(rows, expanded);
  return (
    <Section title="Günler" error={error} onRetry={onRetry}>
      <View style={{ gap: theme.space.sm }}>
        {visible.map((row) => (
          <OverviewRow
            key={row.dayId}
            icon={row.hasTransport ? Plane : row.hasStayEvent ? BedDouble : CalendarDays}
            iconColor={
              row.hasTransport
                ? theme.color.kindTransport
                : row.hasStayEvent
                  ? theme.color.kindStayEvent
                  : theme.color.textMuted
            }
            title={row.title}
            subtitle={row.summary}
            badge={row.isToday ? 'Bugün' : undefined}
            accessibilityLabel={`${row.title}. ${row.summary}${row.isToday ? '. Bugün' : ''}${row.hasTransport ? '. Ulaşım var' : ''}${row.hasStayEvent ? '. Konaklama giriş ya da çıkışı var' : ''}`}
            onPress={() => onOpen(row.dayId)}
          />
        ))}
        {rows.length > COLLAPSE_AFTER_DAYS ? (
          <AddRow
            label={expanded ? 'Daha az göster' : `Tüm günler (${rows.length})`}
            onPress={() => setExpanded((value) => !value)}
          />
        ) : null}
      </View>
    </Section>
  );
}

const styles = StyleSheet.create({
  headerCard: { borderWidth: 1 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  inline: { flexDirection: 'row', alignItems: 'center' },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  destination: { flexShrink: 1, textAlign: 'right' },
  stats: { flexDirection: 'row', borderTopWidth: 1 },
  stat: { flex: 1, alignItems: 'center', paddingVertical: 10, borderWidth: 1 },
  today: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
