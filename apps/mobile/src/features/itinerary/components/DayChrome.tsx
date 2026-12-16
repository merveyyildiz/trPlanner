import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { CalendarDays, Compass, Lightbulb, Plus } from 'lucide-react-native';
import { todayIn, type IanaZone } from '@trplanner/shared';

import { PressableScale, Text, useTheme, withOpacity } from '@/ui';
import { formatDate, formatWeekday } from '@/features/trips/format';
import type { TripDay } from '@/features/trips/trip-types';

import { stripChipWidth } from '../strip-layout';
import { zoneLine } from '../timeline-model';

// Header, day strip and summary card around the timeline. They only present data the screen
// already read from SQLite.

export function DayHeader({ day, dayNumber }: { day: TripDay; dayNumber: number }) {
  const theme = useTheme();
  const isToday = todayIn(day.timezone as IanaZone) === day.date;
  const zone = zoneLine(day.timezone, day.date);
  return (
    <View
      style={{ paddingTop: theme.space.md, paddingBottom: theme.space.sm, gap: theme.space.sm }}
    >
      <View style={[styles.inline, { gap: theme.space.sm }]}>
        <View
          style={[
            styles.pill,
            {
              backgroundColor: theme.color.surfaceTint,
              borderColor: theme.color.border,
              borderRadius: theme.radius.full,
              gap: theme.space.xs,
            },
          ]}
        >
          <CalendarDays size={14} color={theme.color.accent} />
          <Text variant="labelMedium" tone="textMuted">
            {formatDate(day.date)}, {formatWeekday(day.date)}
          </Text>
        </View>
        {isToday ? (
          <View
            style={[
              styles.pill,
              {
                backgroundColor: withOpacity(theme.color.teal, 0.15),
                borderRadius: theme.radius.full,
              },
            ]}
          >
            <Text variant="labelMedium" style={{ color: theme.color.teal }}>
              Bugün
            </Text>
          </View>
        ) : null}
      </View>
      <Text variant="displayMedium" accessibilityRole="header">
        Gün {dayNumber}
        {day.title !== null && day.title !== '' ? ` — ${day.title}` : ''}
      </Text>
      {zone !== null ? (
        <Text variant="bodySmall" tone="textMuted">
          {zone}
        </Text>
      ) : null}
    </View>
  );
}

export function IdeasHeader() {
  const theme = useTheme();
  return (
    <View
      style={{ paddingTop: theme.space.md, paddingBottom: theme.space.sm, gap: theme.space.xs }}
    >
      <Text variant="displayMedium" accessibilityRole="header">
        Fikirler
      </Text>
      <Text variant="bodyMedium" tone="textMuted">
        Henüz bir güne koymadığın şeyler.
      </Text>
    </View>
  );
}

export type DayStripProps = {
  days: readonly TripDay[];
  /** null while Fikirler is the active view. */
  activeDayId: string | null;
  ideasCount: number;
  onSelectDay: (dayId: string) => void;
  onSelectIdeas: () => void;
};

function StripChip({
  label,
  caption,
  accessibilityLabel,
  active,
  onPress,
  icon,
  width,
}: {
  width: number;
  label: string;
  caption: string;
  accessibilityLabel: string;
  active: boolean;
  onPress: () => void;
  icon?: 'ideas';
}) {
  const theme = useTheme();
  const fg = active ? theme.color.accentText : theme.color.textMuted;
  return (
    <PressableScale
      accessibilityRole="tab"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[
        styles.stripChip,
        {
          minHeight: 68,
          width,
          borderRadius: theme.radius.xl,
          paddingHorizontal: theme.space.md,
          // `accent` (not the coral decor colour): white text on coral fails 4.5:1 at label size.
          backgroundColor: active ? theme.color.accent : theme.color.surfaceRaised,
          borderColor: active ? theme.color.accent : theme.color.border,
        },
      ]}
    >
      {icon === 'ideas' ? (
        <Lightbulb size={16} color={fg} />
      ) : (
        <Text variant="labelSmall" style={{ color: fg }}>
          {caption}
        </Text>
      )}
      <Text variant="labelLarge" style={{ color: fg, marginTop: 2 }}>
        {label}
      </Text>
      {icon === 'ideas' ? (
        <Text variant="labelSmall" style={{ color: fg }}>
          {caption}
        </Text>
      ) : null}
    </PressableScale>
  );
}

export function DayStrip({
  days,
  activeDayId,
  ideasCount,
  onSelectDay,
  onSelectIdeas,
}: DayStripProps) {
  const theme = useTheme();
  const [rowWidth, setRowWidth] = useState(0);
  // Ideas is a chip too, so a trip of three days has four.
  const width = stripChipWidth(rowWidth, days.length + 1, theme.space.sm);
  return (
    <ScrollView
      horizontal
      onLayout={(event) => setRowWidth(event.nativeEvent.layout.width)}
      showsHorizontalScrollIndicator={false}
      accessibilityRole="tablist"
      contentContainerStyle={{ gap: theme.space.sm, paddingVertical: theme.space.sm }}
    >
      <StripChip
        icon="ideas"
        width={width}
        label="Fikirler"
        caption={String(ideasCount)}
        accessibilityLabel={`Fikirler, ${ideasCount} öğe`}
        active={activeDayId === null}
        onPress={onSelectIdeas}
      />
      {days.map((day, index) => (
        <StripChip
          key={day.id}
          width={width}
          label={`Gün ${index + 1}`}
          caption={formatDate(day.date, false)}
          accessibilityLabel={`Gün ${index + 1}, ${formatDate(day.date, false)}`}
          active={day.id === activeDayId}
          onPress={() => onSelectDay(day.id)}
        />
      ))}
    </ScrollView>
  );
}

export type DaySummaryProps = {
  countLabel: string;
  totals: readonly string[];
  onAdd: () => void;
};

export function DaySummary({ countLabel, totals, onAdd }: DaySummaryProps) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.summary,
        {
          padding: theme.space.md,
          borderRadius: theme.radius.xl,
          borderColor: theme.color.border,
          backgroundColor: theme.color.surfaceRaised,
          gap: theme.space.md,
          marginVertical: theme.space.sm,
          ...theme.elevation.sm,
        },
      ]}
    >
      <View style={[styles.inline, styles.flex, { gap: theme.space.md }]}>
        <View
          style={[
            styles.summaryIcon,
            { backgroundColor: theme.color.surfaceTint, borderRadius: theme.radius.full },
          ]}
        >
          <Compass size={20} color={theme.color.accent} />
        </View>
        <View style={styles.flex}>
          <Text variant="labelLarge">{countLabel}</Text>
          {totals.length > 0 ? (
            <Text variant="bodySmall" style={{ color: theme.color.teal }}>
              {totals.join(' · ')}
            </Text>
          ) : null}
        </View>
      </View>
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel="Ekle"
        onPress={onAdd}
        style={[
          styles.addPill,
          {
            minHeight: theme.minTouchTarget,
            borderRadius: theme.radius.full,
            paddingHorizontal: theme.space.lg,
            backgroundColor: theme.color.accent,
            gap: theme.space.xs,
          },
        ]}
      >
        <Plus size={16} color={theme.color.accentText} />
        <Text variant="labelLarge" tone="accentText">
          Ekle
        </Text>
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderWidth: StyleSheet.hairlineWidth,
  },
  stripChip: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
  },
  summaryIcon: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
