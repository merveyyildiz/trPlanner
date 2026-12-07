import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { CalendarDays } from 'lucide-react-native';

import { Text, useTheme } from '@/ui';
import { formatDate, formatWeekday } from '@/features/trips/format';
import type { TripDay } from '@/features/trips/trip-types';

import { cityOf } from '../item-format';

export type DayFieldProps = {
  label: string;
  days: readonly TripDay[];
  /** Selected calendar date (`YYYY-MM-DD`), or '' for none. */
  value: string;
  onChange: (day: TripDay) => void;
  /** A reason to disable a day (shown instead of its detail), or undefined to allow it. */
  disabledReason?: (day: TripDay, dayNumber: number) => string | undefined;
  error?: string;
};

/** `12 May Sal · Gün 1`. */
export function dayChipLabel(days: readonly TripDay[], date: string): string {
  const index = days.findIndex((day) => day.date === date);
  const base = `${formatDate(date, false)} ${formatWeekday(date)}`;
  return index < 0 ? base : `${base} · Gün ${index + 1}`;
}

// A day chooser for the forms. The forms are full-screen native modals, and a bottom sheet
// presented from inside one would open behind it, so this uses its own small modal list.
export function DayField({ label, days, value, onChange, disabledReason, error }: DayFieldProps) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const text = value === '' ? 'Gün seç' : dayChipLabel(days, value);
  const hasError = error !== undefined && error !== '';

  return (
    <View style={{ gap: theme.space.xs }}>
      <Text variant="labelLarge" tone={hasError ? 'danger' : 'textMuted'}>
        {label}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${text}`}
        accessibilityHint="Gün seçmek için iki kez dokun"
        onPress={() => setOpen(true)}
        style={[
          styles.field,
          {
            minHeight: theme.minTouchTarget,
            borderRadius: theme.radius.lg,
            borderColor: hasError ? theme.color.danger : theme.color.border,
            backgroundColor: theme.color.surface,
            paddingHorizontal: theme.space.md,
            gap: theme.space.sm,
          },
        ]}
      >
        <CalendarDays size={16} color={theme.color.teal} />
        <Text variant="bodyLarge" style={styles.flex}>
          {text}
        </Text>
      </Pressable>
      {hasError ? (
        <Text variant="bodySmall" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable
          accessible={false}
          onPress={() => setOpen(false)}
          style={[styles.backdrop, { backgroundColor: theme.color.overlay }]}
        >
          <Pressable
            accessibilityViewIsModal
            onPress={(event) => event.stopPropagation()}
            style={[
              styles.panel,
              {
                backgroundColor: theme.color.surfaceRaised,
                borderRadius: theme.radius.xl,
                padding: theme.space.lg,
                gap: theme.space.sm,
              },
            ]}
          >
            <Text variant="titleLarge" accessibilityRole="header">
              {label}
            </Text>
            <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
              {days.map((day, index) => {
                const reason = disabledReason?.(day, index + 1);
                const disabled = reason !== undefined;
                const selected = day.date === value;
                const title = `Gün ${index + 1} · ${formatDate(day.date, false)} ${formatWeekday(day.date)}`;
                return (
                  <Pressable
                    key={day.id}
                    accessibilityRole="button"
                    accessibilityLabel={disabled ? `${title}, ${reason}` : title}
                    accessibilityState={{ disabled, selected }}
                    disabled={disabled}
                    onPress={() => {
                      setOpen(false);
                      onChange(day);
                    }}
                    style={[
                      styles.row,
                      {
                        minHeight: 56,
                        borderRadius: theme.radius.md,
                        paddingHorizontal: theme.space.sm,
                        gap: theme.space.md,
                        opacity: disabled ? 0.45 : 1,
                        backgroundColor: selected ? theme.color.surfaceTint : 'transparent',
                      },
                    ]}
                  >
                    <View style={styles.flex}>
                      <Text variant="labelLarge">{title}</Text>
                      <Text variant="bodySmall" tone="textMuted">
                        {disabled ? reason : (day.title ?? cityOf(day.timezone))}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  field: { flexDirection: 'row', alignItems: 'center', borderWidth: 1 },
  backdrop: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
  panel: { width: '100%', maxWidth: 420 },
  list: { maxHeight: 360 },
  row: { flexDirection: 'row', alignItems: 'center' },
});
