import { useMemo, useState, type ReactElement } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { TRANSPORT_FIELDS_BY_MODE, type City, type TransportMode } from '@trplanner/shared';
import { ChevronDown, ChevronUp, Info } from 'lucide-react-native';

import { CopyRefButton } from '@/features/itinerary/components/CopyRefButton';
import { CostFields } from '@/features/itinerary/components/CostFields';
import { DayField } from '@/features/itinerary/components/DayField';
import { FormModalShell } from '@/features/itinerary/components/FormModalShell';
import { formatDuration } from '@/features/itinerary/item-format';
import type { ItineraryItem } from '@/features/itinerary/types';
import { ValidationError } from '@/features/trips/mutation-helpers';
import type { TripDay } from '@/features/trips/trip-types';
import { PressableScale, Text, TextField, useTheme, withOpacity } from '@/ui';

import { ARRIVAL_OFFSETS, type ArrivalOffset } from '../arrival';
import { TRANSPORT_MESSAGES } from '../operations';
import {
  arrivalZone,
  emptyTransportValues,
  isFieldVisible,
  isTransportDirty,
  maskTime,
  previewTransport,
  validateTransportForm,
  valuesFromTransport,
  zoneChoiceFor,
  type TransportFormErrors,
  type TransportFormInput,
  type TransportFormValues,
} from '../transport-form';
import { MODE_LABEL, TRANSPORT_MODE_ORDER, dateWithWeekday, offsetBadge } from '../transport-model';
import type { TransportDetail } from '../types';
import { CityField } from './CityField';

export type TransportFormModalProps = {
  /** null = add. */
  item: ItineraryItem | null;
  detail: TransportDetail | null;
  days: readonly TripDay[];
  /** The trip's destination cities (quick choices in the city search). */
  destinations: readonly City[];
  /** Departure day for a new transport (the day the user pressed Ekle on) / the item's day. */
  currentDay: TripDay;
  defaultCurrency: string;
  /** Focus the departure time on open (the reminder section's `Saat ekle`). */
  focusTime?: boolean;
  onSubmit: (input: TransportFormInput) => Promise<void>;
  onClose: () => void;
};

const ENDPOINT_NOUN: Record<TransportMode, string> = {
  flight: 'havalimanı',
  train: 'istasyon',
  bus: 'otogar / durak',
  ferry: 'liman',
  car: 'yer',
  other: 'yer',
};
const CARRIER_LABEL: Record<TransportMode, string> = {
  flight: 'Havayolu',
  train: 'Şirket',
  bus: 'Firma',
  ferry: 'Firma',
  car: 'Firma',
  other: 'Firma',
};
const NUMBER_LABEL: Record<TransportMode, string> = {
  flight: 'Uçuş no',
  train: 'Tren no',
  bus: 'Sefer no',
  ferry: 'Sefer no',
  car: 'Sefer no',
  other: 'Sefer no',
};
const CLASS_LABEL: Record<TransportMode, string> = {
  flight: 'Kabin',
  train: 'Sınıf',
  bus: 'Sınıf',
  ferry: 'Sınıf',
  car: 'Sınıf',
  other: 'Sınıf',
};
const OFFSET_VISUAL: Record<ArrivalOffset, string> = {
  [-1]: '−1',
  0: 'Aynı gün',
  1: '+1',
  2: '+2',
};
const OFFSET_SPOKEN: Record<ArrivalOffset, string> = {
  [-1]: 'Bir önceki gün',
  0: 'Aynı gün',
  1: 'Ertesi gün',
  2: '2 gün sonra',
};

type FieldName = keyof TransportFormErrors;

export function TransportFormModal({
  item,
  detail,
  days,
  destinations,
  currentDay,
  defaultCurrency,
  focusTime = false,
  onSubmit,
  onClose,
}: TransportFormModalProps) {
  const theme = useTheme();
  const { fontScale } = useWindowDimensions();
  const stack = fontScale > 1.3;

  const initial = useMemo(
    () =>
      item === null
        ? emptyTransportValues({
            depDate: currentDay.date,
            depPlace: zoneChoiceFor(currentDay.timezone, destinations),
            arrPlace: zoneChoiceFor(currentDay.timezone, destinations),
            defaultCurrency,
          })
        : valuesFromTransport({
            item,
            detail,
            dayDate: currentDay.date,
            dayZone: currentDay.timezone,
            defaultCurrency,
            preferred: destinations,
          }),
    [item, detail, currentDay, destinations, defaultCurrency],
  );
  const [values, setValues] = useState<TransportFormValues>(initial);
  const [touched, setTouched] = useState<ReadonlySet<FieldName>>(new Set());
  const [attempted, setAttempted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(() => hasMoreDetails(initial));

  const set = <K extends keyof TransportFormValues>(key: K, value: TransportFormValues[K]): void =>
    setValues((previous) => ({ ...previous, [key]: value }));
  const touch = (field: FieldName): void => setTouched((previous) => new Set(previous).add(field));

  const { errors } = useMemo(() => validateTransportForm(values), [values]);
  const shown = (field: FieldName): string | undefined =>
    attempted || touched.has(field) ? errors[field] : undefined;
  const preview = useMemo(() => previewTransport(values), [values]);

  const { mode } = values;
  const visible = (field: Parameters<typeof isFieldVisible>[1]): boolean =>
    isFieldVisible(mode, field);
  const hasCodes = visible('from_code');
  const depTimed = /^\d\d:\d\d$/.test(values.depTime);
  const arrZone = arrivalZone(values);
  const composedTitle =
    validateTransportForm({ ...values, title: '' }).input?.title ?? MODE_LABEL[mode];

  const save = async (): Promise<void> => {
    setAttempted(true);
    const result = validateTransportForm(values);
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

  // The before-departure case has its own inline message under the duration readout.
  const arrTimeError =
    shown('arrTime') === TRANSPORT_MESSAGES.arrivalBeforeDeparture ? undefined : shown('arrTime');

  const nameAndCode = (side: 'dep' | 'arr'): ReactElement => {
    const prefix = side === 'dep' ? 'Kalkış' : 'Varış';
    const name = side === 'dep' ? values.depName : values.arrName;
    const code = side === 'dep' ? values.depCode : values.arrCode;
    return (
      <View style={[stack ? styles.column : styles.row, { gap: theme.space.sm }]}>
        <View style={stack ? undefined : styles.flex}>
          <TextField
            label={`${prefix} ${ENDPOINT_NOUN[mode]}`}
            value={name}
            onChangeText={(text) => set(side === 'dep' ? 'depName' : 'arrName', text)}
            maxLength={200}
          />
        </View>
        {hasCodes ? (
          <View style={stack ? undefined : styles.code}>
            <TextField
              label={mode === 'flight' ? `${prefix} IATA kodu` : `${prefix} kodu`}
              value={code}
              onChangeText={(text) =>
                set(side === 'dep' ? 'depCode' : 'arrCode', text.toUpperCase().slice(0, 8))
              }
              onBlur={() => touch(side === 'dep' ? 'depCode' : 'arrCode')}
              placeholder={mode === 'flight' ? 'IST' : undefined}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={mode === 'flight' ? 3 : 8}
              error={shown(side === 'dep' ? 'depCode' : 'arrCode')}
            />
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <FormModalShell
      title={item === null ? 'Yeni ulaşım' : 'Ulaşımı düzenle'}
      canSave={!saving}
      dirty={isTransportDirty(values, initial)}
      saveError={saveError}
      onSave={() => void save()}
      onClose={onClose}
    >
      <View style={{ gap: theme.space.xs }}>
        <Text variant="labelLarge" tone="textMuted">
          Ulaşım türü
        </Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          accessibilityRole="tablist"
          contentContainerStyle={{ gap: theme.space.sm }}
        >
          {TRANSPORT_MODE_ORDER.map((candidate) => {
            const selected = candidate === mode;
            return (
              <PressableScale
                key={candidate}
                accessibilityRole="tab"
                accessibilityLabel={MODE_LABEL[candidate]}
                accessibilityState={{ selected }}
                onPress={() => set('mode', candidate)}
                style={[
                  styles.tab,
                  {
                    minHeight: theme.minTouchTarget,
                    minWidth: theme.minTouchTarget,
                    paddingHorizontal: theme.space.md,
                    borderRadius: theme.radius.full,
                    backgroundColor: selected
                      ? withOpacity(theme.color.kindTransport, 0.3)
                      : theme.color.surface,
                    borderColor: selected ? theme.color.kindTransport : theme.color.border,
                  },
                ]}
              >
                <Text variant="labelLarge">{MODE_LABEL[candidate]}</Text>
              </PressableScale>
            );
          })}
        </ScrollView>
      </View>

      <View style={{ gap: theme.space.md }}>
        <Text variant="titleMedium" accessibilityRole="header">
          Kalkış
        </Text>
        <DayField
          label="Kalkış günü"
          days={days}
          value={values.depDate}
          onChange={(day) => set('depDate', day.date)}
          error={shown('depDate')}
        />
        <TextField
          label="Kalkış saati (SS:dd)"
          autoFocus={focusTime}
          value={values.depTime}
          onChangeText={(text) => set('depTime', maskTime(text))}
          onBlur={() => touch('depTime')}
          placeholder="Saat ekle"
          keyboardType="number-pad"
          maxLength={5}
          error={shown('depTime')}
        />
        <CityField
          label="Kalkış şehri"
          value={values.depPlace}
          destinations={destinations}
          onChange={(choice) => set('depPlace', choice)}
        />
        {nameAndCode('dep')}
      </View>

      <View style={{ gap: theme.space.md }}>
        <Text variant="titleMedium" accessibilityRole="header">
          Varış
        </Text>
        <CityField
          label="Varış şehri"
          value={arrZone}
          destinations={destinations}
          sameAs={values.depPlace}
          onChange={(choice) => set('arrPlace', choice)}
        />
        <TextField
          label="Varış saati (SS:dd)"
          value={values.arrTime}
          onChangeText={(text) => set('arrTime', maskTime(text))}
          onBlur={() => touch('arrTime')}
          placeholder="Saat ekle"
          keyboardType="number-pad"
          maxLength={5}
          disabled={!depTimed}
          error={arrTimeError}
        />
        <View style={{ gap: theme.space.xs }}>
          <Text variant="labelLarge" tone="textMuted">
            Varış tarihi
          </Text>
          <View accessibilityRole="radiogroup" style={[styles.rowWrap, { gap: theme.space.sm }]}>
            {ARRIVAL_OFFSETS.map((offset) => {
              const selected = preview.offset === offset;
              return (
                <PressableScale
                  key={offset}
                  accessibilityRole="radio"
                  accessibilityLabel={OFFSET_SPOKEN[offset]}
                  accessibilityState={{ selected, checked: selected }}
                  onPress={() => set('arrOffset', offset)}
                  style={[
                    styles.tab,
                    {
                      minHeight: theme.minTouchTarget,
                      minWidth: theme.minTouchTarget,
                      paddingHorizontal: theme.space.md,
                      borderRadius: theme.radius.md,
                      backgroundColor: selected
                        ? withOpacity(theme.color.kindTransport, 0.3)
                        : theme.color.surface,
                      borderColor: selected ? theme.color.kindTransport : theme.color.border,
                    },
                  ]}
                >
                  <Text variant="labelLarge">{OFFSET_VISUAL[offset]}</Text>
                </PressableScale>
              );
            })}
          </View>
          {preview.arrivalDate !== null ? (
            <Text variant="bodySmall" tone="textMuted">
              {dateWithWeekday(preview.arrivalDate)}
              {preview.offset !== 0 ? ` · ${offsetBadge(preview.offset)} gün` : ''}
            </Text>
          ) : null}
        </View>
        {nameAndCode('arr')}

        <View accessibilityLiveRegion="polite" style={{ gap: theme.space.xs }}>
          {preview.invalidOrder ? (
            <Text variant="bodySmall" tone="danger" accessibilityRole="alert">
              {TRANSPORT_MESSAGES.arrivalBeforeDeparture}
            </Text>
          ) : preview.minutes !== null ? (
            <>
              <Text variant="labelLarge">Süre: {formatDuration(preview.minutes)}</Text>
              {preview.westbound ? (
                <View style={[styles.row, { gap: theme.space.xs }]}>
                  <Info size={14} color={theme.color.textMuted} />
                  <Text variant="bodySmall" tone="textMuted" style={styles.flex}>
                    Yerel saatle kalkıştan önce varıyor · süre {formatDuration(preview.minutes)}
                  </Text>
                </View>
              ) : null}
            </>
          ) : null}
        </View>
      </View>

      {visible('carrier') || visible('number') ? (
        <View style={[stack ? styles.column : styles.row, { gap: theme.space.sm }]}>
          {visible('carrier') ? (
            <View style={stack ? undefined : styles.flex}>
              <TextField
                label={CARRIER_LABEL[mode]}
                value={values.carrier}
                onChangeText={(text) => set('carrier', text)}
                maxLength={100}
              />
            </View>
          ) : null}
          {visible('number') ? (
            <View style={stack ? undefined : styles.number}>
              <TextField
                label={NUMBER_LABEL[mode]}
                value={values.number}
                onChangeText={(text) => set('number', text)}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={50}
              />
            </View>
          ) : null}
        </View>
      ) : null}

      {visible('seat') ? (
        <TextField
          label={mode === 'ferry' ? 'Koltuk / kabin' : 'Koltuk'}
          value={values.seat}
          onChangeText={(text) => set('seat', text)}
          maxLength={50}
        />
      ) : null}

      <View style={{ gap: theme.space.md }}>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="Diğer ayrıntılar"
          accessibilityState={{ expanded: moreOpen }}
          onPress={() => setMoreOpen((open) => !open)}
          style={[styles.row, styles.toggle, { minHeight: theme.minTouchTarget }]}
        >
          <Text variant="labelLarge" style={styles.flex}>
            Diğer ayrıntılar
          </Text>
          {moreOpen ? (
            <ChevronUp size={18} color={theme.color.textMuted} />
          ) : (
            <ChevronDown size={18} color={theme.color.textMuted} />
          )}
        </PressableScale>
        {moreOpen ? (
          <View style={{ gap: theme.space.md }}>
            {visible('terminal') ? (
              <TextField
                label="Terminal"
                value={values.terminal}
                onChangeText={(text) => set('terminal', text)}
                maxLength={50}
              />
            ) : null}
            {visible('gate') ? (
              <TextField
                label="Kapı"
                value={values.gate}
                onChangeText={(text) => set('gate', text)}
                maxLength={50}
              />
            ) : null}
            {visible('platform') ? (
              <TextField
                label="Peron"
                value={values.platform}
                onChangeText={(text) => set('platform', text)}
                maxLength={50}
              />
            ) : null}
            {visible('coach') ? (
              <TextField
                label="Vagon"
                value={values.coach}
                onChangeText={(text) => set('coach', text)}
                maxLength={50}
              />
            ) : null}
            {visible('travel_class') ? (
              <TextField
                label={CLASS_LABEL[mode]}
                value={values.travelClass}
                onChangeText={(text) => set('travelClass', text)}
                maxLength={50}
              />
            ) : null}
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
            <TextField
              label="Açıklama"
              value={values.description}
              onChangeText={(text) => set('description', text)}
              multiline
              placeholder="İsteğe bağlı"
            />
          </View>
        ) : null}
      </View>

      <CostFields
        amount={values.costAmount}
        currency={values.costCurrency}
        onAmountChange={(text) => set('costAmount', text)}
        onCurrencyChange={(text) => set('costCurrency', text)}
        onBlur={() => touch('cost')}
        amountError={shown('cost')}
        currencyError={shown('currency')}
      />

      <View style={[styles.row, { gap: theme.space.xs, alignItems: 'flex-end' }]}>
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
        label="Başlık"
        value={values.title}
        onChangeText={(text) => set('title', text)}
        placeholder={composedTitle}
        maxLength={200}
      />
    </FormModalShell>
  );
}

/** The collapsed group opens by itself when any of its fields already has a value. */
function hasMoreDetails(values: TransportFormValues): boolean {
  const mode = values.mode;
  const fields = TRANSPORT_FIELDS_BY_MODE[mode];
  return (
    (fields.includes('terminal') && values.terminal !== '') ||
    (fields.includes('gate') && values.gate !== '') ||
    (fields.includes('platform') && values.platform !== '') ||
    (fields.includes('coach') && values.coach !== '') ||
    (fields.includes('travel_class') && values.travelClass !== '') ||
    values.bookingUrl !== '' ||
    values.description !== ''
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'flex-start' },
  column: { flexDirection: 'column' },
  rowWrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  code: { width: 108 },
  number: { width: 140 },
  tab: { alignItems: 'center', justifyContent: 'center', borderWidth: 1.5 },
  toggle: { alignItems: 'center' },
});
