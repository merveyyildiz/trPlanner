import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Check } from 'lucide-react-native';

import type { TripDay } from '@/features/trips/trip-types';
import { Button, PressableScale, Text, TextField, useTheme } from '@/ui';

import { PickerModal } from './PickerModal';

import { FORM_MESSAGES, parseDateInput } from '../expense-form';
import { dayGroupTitle } from '../expense-model';

export type DateSheetProps = {
  visible: boolean;
  days: readonly TripDay[];
  /** Today when it is one of the trip's days (gets the `Bugün` pill). */
  today: string | null;
  value: string | null;
  onSelect: (date: string | null) => void;
  onDismiss: () => void;
};

/**
 * Pick the day an expense was paid (UX spec S4.1): no date, a trip day, or any date typed as
 * GG.AA.YYYY (deposits and visa fees fall outside the trip; no native picker dependency).
 */
export function DateSheet({ visible, days, today, value, onSelect, onDismiss }: DateSheetProps) {
  const theme = useTheme();
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | undefined>(undefined);
  const sorted = [...days].sort((a, b) => (a.date < b.date ? -1 : 1));

  const confirmTyped = (): void => {
    const date = parseDateInput(text);
    if (date === null) {
      setError(FORM_MESSAGES.date);
      return;
    }
    setError(undefined);
    setTyping(false);
    setText('');
    onSelect(date);
  };

  return (
    <PickerModal visible={visible} onDismiss={onDismiss} title="Harcama tarihi">
      <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
        <Row label="Tarih yok" selected={value === null} onPress={() => onSelect(null)} muted />
        {sorted.map((day, index) => (
          <Row
            key={day.id}
            label={dayGroupTitle(day.date, index + 1)}
            selected={value === day.date}
            pill={day.date === today ? 'Bugün' : undefined}
            onPress={() => onSelect(day.date)}
          />
        ))}
        {typing ? (
          <View style={{ gap: theme.space.sm, paddingVertical: theme.space.sm }}>
            <TextField
              label="GG.AA.YYYY"
              value={text}
              onChangeText={(next) => setText(formatDateMask(next))}
              keyboardType="number-pad"
              placeholder="14.05.2026"
              maxLength={10}
              error={error}
              autoFocus
            />
            <Button label="Tamam" onPress={confirmTyped} />
          </View>
        ) : (
          <Row label="Başka bir tarih" selected={false} onPress={() => setTyping(true)} />
        )}
      </ScrollView>
    </PickerModal>
  );
}

/** Inserts the dots while typing: `14052026` -> `14.05.2026`. */
export function formatDateMask(input: string): string {
  const digits = input.replace(/\D/g, '').slice(0, 8);
  const parts = [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4, 8)].filter(
    (part) => part !== '',
  );
  return parts.join('.');
}

function Row({
  label,
  selected,
  onPress,
  muted = false,
  pill,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  muted?: boolean;
  pill?: string;
}) {
  const theme = useTheme();
  return (
    <PressableScale
      accessibilityRole="radio"
      accessibilityLabel={pill === undefined ? label : `${label}, ${pill}`}
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={[
        styles.row,
        { minHeight: 56, gap: theme.space.sm, borderBottomColor: theme.color.border },
      ]}
    >
      <Text variant="bodyLarge" tone={muted ? 'textMuted' : 'text'} style={styles.flex}>
        {label}
      </Text>
      {pill !== undefined ? (
        <View
          style={[
            styles.pill,
            { borderColor: theme.color.border, borderRadius: theme.radius.full },
          ]}
        >
          <Text variant="labelSmall">{pill}</Text>
        </View>
      ) : null}
      {selected ? <Check size={18} color={theme.color.accent} /> : null}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  list: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  flex: { flex: 1 },
  pill: { borderWidth: 1, paddingHorizontal: 8, paddingVertical: 2 },
});
