import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { CalendarDays, Lightbulb } from 'lucide-react-native';

import { Sheet, Text, useTheme } from '@/ui';
import { formatDate, formatWeekday } from '@/features/trips/format';
import type { TripDay } from '@/features/trips/trip-types';

import { cityOf } from '../item-format';

export type MoveTarget = { kind: 'ideas' } | { kind: 'day'; day: TripDay; dayNumber: number };

export type DayPickerSheetProps = {
  visible: boolean;
  days: readonly TripDay[];
  counts: { byDay: Record<string, number>; ideas: number };
  /** The day the item is on now (disabled row); null when it is in Fikirler. */
  currentDayId: string | null;
  /** Fikirler is a target only for items that are on a day. */
  includeIdeas: boolean;
  onPick: (target: MoveTarget) => void;
  onDismiss: () => void;
};

type RowProps = {
  label: string;
  detail: string;
  disabledNote?: string;
  icon: 'day' | 'ideas';
  onPress: () => void;
};

function PickerRow({ label, detail, disabledNote, icon, onPress }: RowProps) {
  const theme = useTheme();
  const disabled = disabledNote !== undefined;
  const Icon = icon === 'ideas' ? Lightbulb : CalendarDays;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={disabled ? `${label}, ${disabledNote}` : `${label}, ${detail}`}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.row,
        {
          minHeight: 56,
          gap: theme.space.md,
          borderRadius: theme.radius.md,
          paddingHorizontal: theme.space.sm,
          opacity: disabled ? 0.45 : 1,
        },
      ]}
    >
      <Icon size={20} color={theme.color.teal} />
      <View style={styles.flex}>
        <Text variant="labelLarge">{label}</Text>
        <Text variant="bodySmall" tone="textMuted">
          {disabled ? disabledNote : detail}
        </Text>
      </View>
    </Pressable>
  );
}

export function DayPickerSheet({
  visible,
  days,
  counts,
  currentDayId,
  includeIdeas,
  onPick,
  onDismiss,
}: DayPickerSheetProps) {
  return (
    <Sheet visible={visible} onDismiss={onDismiss} title="Nereye taşıyalım?">
      <ScrollView style={styles.list} nestedScrollEnabled keyboardShouldPersistTaps="handled">
        {includeIdeas ? (
          <PickerRow
            icon="ideas"
            label="Fikirler"
            detail={`${counts.ideas} fikir`}
            onPress={() => onPick({ kind: 'ideas' })}
          />
        ) : null}
        {days.map((day, index) => (
          <PickerRow
            key={day.id}
            icon="day"
            label={`Gün ${index + 1}`}
            detail={`${formatDate(day.date, false)} ${formatWeekday(day.date)} · ${day.title ?? cityOf(day.timezone)} · ${counts.byDay[day.id] ?? 0} öğe`}
            disabledNote={day.id === currentDayId ? 'Şu an bu günde' : undefined}
            onPress={() => onPick({ kind: 'day', day, dayNumber: index + 1 })}
          />
        ))}
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  list: { maxHeight: 360 },
  row: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
});
