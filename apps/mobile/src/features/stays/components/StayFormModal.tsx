import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { CopyRefButton } from '@/features/itinerary/components/CopyRefButton';
import { CostFields } from '@/features/itinerary/components/CostFields';
import { DayField } from '@/features/itinerary/components/DayField';
import { FormModalShell } from '@/features/itinerary/components/FormModalShell';
import { ValidationError } from '@/features/trips/mutation-helpers';
import type { TripDay } from '@/features/trips/trip-types';
import { Text, TextField, useTheme } from '@/ui';

import {
  STAY_FORM_MESSAGES,
  emptyStayValues,
  isStayDirty,
  maskTime,
  nightsLabel,
  validateStayForm,
  valuesFromStay,
  type StayFormErrors,
  type StayFormInput,
  type StayFormValues,
} from '../stay-form';
import type { Stay } from '../types';

export type StayFormModalProps = {
  /** null = add. */
  stay: Stay | null;
  days: readonly TripDay[];
  /** Check-in default for a new stay: the day the user pressed Ekle on. */
  currentDay: TripDay;
  defaultCurrency: string;
  /** Focus that time field on open (the reminder section's `Saat ekle`). */
  focusTime?: 'check_in' | 'check_out';
  onSubmit: (input: StayFormInput) => Promise<void>;
  onClose: () => void;
};

type FieldName = keyof StayFormErrors;

export function StayFormModal({
  stay,
  days,
  currentDay,
  defaultCurrency,
  focusTime,
  onSubmit,
  onClose,
}: StayFormModalProps) {
  const theme = useTheme();
  const initial = useMemo(() => {
    if (stay !== null) return valuesFromStay(stay, defaultCurrency);
    const index = days.findIndex((day) => day.id === currentDay.id);
    // Default check-out: the next trip day, when there is one (the user can change it).
    const next = index >= 0 ? days[index + 1] : undefined;
    return emptyStayValues({
      checkInDate: currentDay.date,
      checkOutDate: next?.date ?? '',
      defaultCurrency,
    });
  }, [stay, days, currentDay, defaultCurrency]);
  const [values, setValues] = useState<StayFormValues>(initial);
  const [touched, setTouched] = useState<ReadonlySet<FieldName>>(new Set());
  const [attempted, setAttempted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const set = <K extends keyof StayFormValues>(key: K, value: StayFormValues[K]): void =>
    setValues((previous) => ({ ...previous, [key]: value }));
  const touch = (field: FieldName): void => setTouched((previous) => new Set(previous).add(field));

  const bounds = useMemo(
    () => ({ start: days[0]?.date ?? null, end: days[days.length - 1]?.date ?? null }),
    [days],
  );
  const { errors } = useMemo(() => validateStayForm(values, bounds), [values, bounds]);
  const shown = (field: FieldName): string | undefined =>
    attempted || touched.has(field) ? errors[field] : undefined;
  const nights = nightsLabel(values.checkInDate, values.checkOutDate);

  const save = async (): Promise<void> => {
    setAttempted(true);
    const result = validateStayForm(values, bounds);
    if (result.input === null) {
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      await onSubmit(result.input);
    } catch (reason) {
      setSaveError(
        reason instanceof ValidationError ? reason.message : 'Kaydedilemedi. Tekrar dene.',
      );
      setSaving(false);
    }
  };

  return (
    <FormModalShell
      title={stay === null ? 'Yeni konaklama' : 'Konaklamayı düzenle'}
      canSave={values.name.trim() !== '' && !saving}
      dirty={isStayDirty(values, initial)}
      saveError={saveError}
      onSave={() => void save()}
      onClose={onClose}
    >
      <TextField
        label="Ad"
        value={values.name}
        // Touched by typing, not by blur: focus can bounce while the modal opens, and that must not
        // already shout "Ad gerekli". Only an edited field, or a save attempt, reveals the error.
        onChangeText={(text) => {
          set('name', text);
          touch('name');
        }}
        placeholder="Örn. Hotel Astoria"
        autoFocus={stay === null}
        maxLength={200}
        error={shown('name')}
      />
      <TextField
        label="Adres"
        value={values.address}
        onChangeText={(text) => set('address', text)}
        multiline
        numberOfLines={3}
        placeholder="İsteğe bağlı"
        maxLength={500}
      />

      <View style={{ gap: theme.space.md }}>
        <Text variant="titleMedium" accessibilityRole="header">
          Giriş
        </Text>
        <DayField
          label="Giriş günü"
          days={days}
          value={values.checkInDate}
          onChange={(day) => set('checkInDate', day.date)}
          error={shown('checkInDate')}
        />
        <TextField
          label="Giriş saati (SS:dd)"
          autoFocus={focusTime === 'check_in'}
          value={values.checkInTime}
          onChangeText={(text) => set('checkInTime', maskTime(text))}
          onBlur={() => touch('checkInTime')}
          placeholder="Saat ekle"
          keyboardType="number-pad"
          maxLength={5}
          error={shown('checkInTime')}
        />
      </View>

      <View style={{ gap: theme.space.md }}>
        <Text variant="titleMedium" accessibilityRole="header">
          Çıkış
        </Text>
        <DayField
          label="Çıkış günü"
          days={days}
          value={values.checkOutDate}
          onChange={(day) => set('checkOutDate', day.date)}
          disabledReason={(day) =>
            values.checkInDate !== '' && day.date <= values.checkInDate
              ? STAY_FORM_MESSAGES.afterCheckIn
              : undefined
          }
          error={shown('checkOutDate')}
        />
        <TextField
          label="Çıkış saati (SS:dd)"
          autoFocus={focusTime === 'check_out'}
          value={values.checkOutTime}
          onChangeText={(text) => set('checkOutTime', maskTime(text))}
          onBlur={() => touch('checkOutTime')}
          placeholder="Saat ekle"
          keyboardType="number-pad"
          maxLength={5}
          error={shown('checkOutTime')}
        />
      </View>

      <View accessibilityLiveRegion="polite">
        {nights !== null ? <Text variant="labelLarge">{nights}</Text> : null}
      </View>

      <CostFields
        label="Toplam ücret"
        amount={values.costAmount}
        currency={values.costCurrency}
        onAmountChange={(text) => set('costAmount', text)}
        onCurrencyChange={(text) => set('costCurrency', text)}
        onBlur={() => touch('cost')}
        amountError={shown('cost')}
        currencyError={shown('currency')}
      />

      <View style={styles.bookingRow}>
        <View style={styles.flex}>
          <TextField
            label="Rezervasyon kodu"
            value={values.bookingRef}
            onChangeText={(text) => set('bookingRef', text)}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={100}
          />
        </View>
        {values.bookingRef.trim() !== '' ? (
          <CopyRefButton value={values.bookingRef.trim()} />
        ) : null}
      </View>
      <TextField
        label="Rezervasyon bağlantısı"
        value={values.bookingUrl}
        onChangeText={(text) => set('bookingUrl', text)}
        onBlur={() => touch('bookingUrl')}
        placeholder="https://…"
        keyboardType="url"
        autoCapitalize="none"
        autoCorrect={false}
        error={shown('bookingUrl')}
      />
    </FormModalShell>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bookingRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 4 },
});
