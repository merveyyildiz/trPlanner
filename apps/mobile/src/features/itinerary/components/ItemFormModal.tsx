import { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';

import type { MealDetailInput } from '@/features/meals/operations';
import { MealTypeChips } from '@/features/meals/components/MealTypeChips';
import { PartySizeStepper } from '@/features/meals/components/PartySizeStepper';
import type { MealDetail } from '@/features/meals/types';
import { Chip, Dialog, Text, TextField, useTheme } from '@/ui';

import {
  emptyFormValues,
  isDirty,
  maskTime,
  validateItemForm,
  valuesFromItem,
  type FormContext,
  type FormErrors,
  type ItemFormValues,
} from '../item-form';
import { KIND_LABEL, SELECTABLE_KINDS } from '../item-format';
import type { UpdateItemInput } from '../operations';
import type { ItemKind, ItineraryItem } from '../types';

export type ItemFormModalProps = {
  /** null = add. */
  item: ItineraryItem | null;
  context: FormContext;
  defaultCurrency: string;
  /** Kind preselected when adding (the day's kind picker chose it). */
  initialKind?: ItemKind;
  /** The item's meal detail, when editing a meal that has one. */
  meal?: MealDetail | null;
  /** Focus the start time on open (the reminder section's `Saat ekle`). */
  focusTime?: boolean;
  /** `meal` is passed (as 2nd argument) only when the kind is `meal`. */
  onSubmit: (input: UpdateItemInput, meal?: MealDetailInput) => Promise<void>;
  onClose: () => void;
};

const DURATION_CHIPS: readonly { label: string; minutes: number }[] = [
  { label: '30 dk', minutes: 30 },
  { label: '1 sa', minutes: 60 },
  { label: '2 sa', minutes: 120 },
  { label: '3 sa', minutes: 180 },
];
const CURRENCY_CHIPS = ['TRY', 'EUR', 'USD', 'GBP'] as const;

type FieldName = keyof FormErrors;

export function ItemFormModal({
  item,
  context,
  defaultCurrency,
  initialKind,
  meal = null,
  focusTime = false,
  onSubmit,
  onClose,
}: ItemFormModalProps) {
  const theme = useTheme();
  const initial = useMemo(
    () =>
      item === null
        ? { ...emptyFormValues(defaultCurrency), kind: initialKind ?? 'activity' }
        : valuesFromItem(item, defaultCurrency, meal),
    [item, defaultCurrency, initialKind, meal],
  );
  const [values, setValues] = useState<ItemFormValues>(initial);
  const [touched, setTouched] = useState<ReadonlySet<FieldName>>(new Set());
  const [attempted, setAttempted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const set = <K extends keyof ItemFormValues>(key: K, value: ItemFormValues[K]): void =>
    setValues((previous) => ({ ...previous, [key]: value }));
  const touch = (field: FieldName): void => setTouched((previous) => new Set(previous).add(field));

  const { errors } = useMemo(() => validateItemForm(values, context), [values, context]);
  const shown = (field: FieldName): string | undefined =>
    attempted || touched.has(field) ? errors[field] : undefined;

  const timed = context.baseDate !== null;
  const reservedKind = item !== null && !SELECTABLE_KINDS.includes(item.kind);
  const isNote = values.kind === 'note';
  const isMeal = values.kind === 'meal';
  const endsNextDay =
    timed &&
    values.endMode === 'end' &&
    /^\d\d:\d\d$/.test(values.start) &&
    /^\d\d:\d\d$/.test(values.end) &&
    values.end < values.start;

  const save = async (): Promise<void> => {
    setAttempted(true);
    const result = validateItemForm(values, context);
    if (result.input === null) {
      return;
    }
    setSaving(true);
    setSaveFailed(false);
    try {
      if (result.meal === null) {
        await onSubmit(result.input);
      } else {
        await onSubmit(result.input, result.meal);
      }
    } catch {
      setSaveFailed(true);
      setSaving(false);
    }
  };

  const requestClose = (): void => {
    if (isDirty(values, initial)) {
      setConfirmDiscard(true);
    } else {
      onClose();
    }
  };

  const canSave = values.title.trim() !== '' && !saving;

  return (
    <Modal visible animationType="slide" onRequestClose={requestClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[styles.flex, { backgroundColor: theme.color.bg }]}
      >
        <View
          style={[
            styles.header,
            { paddingHorizontal: theme.space.lg, borderBottomColor: theme.color.border },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Vazgeç"
            onPress={requestClose}
            style={[styles.headerButton, { minHeight: theme.minTouchTarget }]}
          >
            <Text variant="labelLarge">Vazgeç</Text>
          </Pressable>
          <Text variant="titleMedium" accessibilityRole="header">
            {item === null ? 'Yeni öğe' : 'Öğeyi düzenle'}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Kaydet"
            accessibilityState={{ disabled: !canSave }}
            disabled={!canSave}
            onPress={() => void save()}
            style={[
              styles.headerButton,
              { minHeight: theme.minTouchTarget, opacity: canSave ? 1 : 0.4 },
            ]}
          >
            <Text variant="labelLarge" tone="accent">
              Kaydet
            </Text>
          </Pressable>
        </View>

        <ScrollView
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{
            padding: theme.space.lg,
            gap: theme.space.lg,
            paddingBottom: theme.space.xxxl,
          }}
        >
          <View style={{ gap: theme.space.xs }}>
            <Text variant="labelLarge" tone="textMuted">
              Tür
            </Text>
            {reservedKind && item !== null ? (
              <Text variant="bodyMedium">{KIND_LABEL[item.kind]}</Text>
            ) : (
              <View style={[styles.rowWrap, { gap: theme.space.sm }]}>
                {SELECTABLE_KINDS.map((kind: ItemKind) => (
                  <Chip
                    key={kind}
                    kind={kind}
                    label={KIND_LABEL[kind]}
                    selected={values.kind === kind}
                    onPress={() => set('kind', kind)}
                  />
                ))}
              </View>
            )}
          </View>

          <TextField
            label="Başlık"
            value={values.title}
            // Same rule as the stay form: touched by typing, not by a blur on open.
            onChangeText={(text) => {
              set('title', text);
              touch('title');
            }}
            placeholder={isMeal ? 'Örn. Café Central' : 'Örn. Kolezyum turu'}
            autoFocus={item === null}
            error={shown('title')}
          />

          {isMeal ? (
            <>
              <MealTypeChips value={values.mealType} onChange={(type) => set('mealType', type)} />
              <PartySizeStepper
                value={values.partySize}
                onChange={(size) => set('partySize', size)}
              />
              <TextField
                label="Web sitesi"
                value={values.website}
                onChangeText={(text) => set('website', text)}
                onBlur={() => touch('website')}
                placeholder="https://…"
                keyboardType="url"
                autoCapitalize="none"
                autoCorrect={false}
                error={shown('website')}
              />
            </>
          ) : null}

          {timed ? (
            <View style={{ gap: theme.space.md }}>
              <TextField
                label={isMeal ? 'Saat / rezervasyon saati (SS:dd)' : 'Başlangıç saati (SS:dd)'}
                value={values.start}
                autoFocus={focusTime}
                onChangeText={(text) => set('start', maskTime(text))}
                onBlur={() => touch('start')}
                placeholder="Saat ekle"
                keyboardType="number-pad"
                maxLength={5}
                error={shown('start')}
              />
              <View style={[styles.rowWrap, { gap: theme.space.sm }]}>
                {(['end', 'duration'] as const).map((mode) => (
                  <Chip
                    key={mode}
                    label={mode === 'end' ? 'Bitiş saati' : 'Süre'}
                    selected={values.endMode === mode}
                    onPress={() => set('endMode', mode)}
                  />
                ))}
              </View>
              {values.endMode === 'end' ? (
                <View style={{ gap: theme.space.xs }}>
                  <TextField
                    label="Bitiş saati (SS:dd)"
                    value={values.end}
                    onChangeText={(text) => set('end', maskTime(text))}
                    onBlur={() => touch('end')}
                    placeholder="Saat ekle"
                    keyboardType="number-pad"
                    maxLength={5}
                    disabled={values.start.trim() === ''}
                    error={shown('end')}
                  />
                  {endsNextDay ? (
                    <Text variant="bodySmall" tone="textMuted">
                      Ertesi gün biter (+1)
                    </Text>
                  ) : null}
                </View>
              ) : null}
            </View>
          ) : null}

          {!timed || values.endMode === 'duration' ? (
            <View style={{ gap: theme.space.sm }}>
              <View style={[styles.rowWrap, { gap: theme.space.sm }]}>
                {DURATION_CHIPS.map((chip) => (
                  <Chip
                    key={chip.label}
                    label={chip.label}
                    selected={values.duration === String(chip.minutes)}
                    onPress={() => set('duration', String(chip.minutes))}
                  />
                ))}
              </View>
              <TextField
                label="Süre (dakika)"
                value={values.duration}
                onChangeText={(text) => set('duration', text.replace(/\D/g, '').slice(0, 4))}
                onBlur={() => touch('duration')}
                placeholder="Örn. 90"
                keyboardType="number-pad"
                error={shown('duration')}
              />
            </View>
          ) : null}

          <TextField
            label="Açıklama"
            value={values.description}
            onChangeText={(text) => set('description', text)}
            multiline
            placeholder="İsteğe bağlı"
          />

          <TextField
            label="Konum"
            value={values.location}
            onChangeText={(text) => set('location', text)}
            placeholder="Örn. Piazza del Colosseo"
          />

          {!isNote ? (
            <>
              <View style={{ gap: theme.space.sm }}>
                <TextField
                  label={isMeal ? 'Tahmini ücret' : 'Ücret'}
                  value={values.costAmount}
                  onChangeText={(text) => set('costAmount', text)}
                  onBlur={() => touch('cost')}
                  placeholder="Örn. 45,00"
                  keyboardType="decimal-pad"
                  error={shown('cost')}
                />
                <View style={[styles.rowWrap, { gap: theme.space.sm }]}>
                  {CURRENCY_CHIPS.map((code) => (
                    <Chip
                      key={code}
                      label={code}
                      selected={values.costCurrency === code}
                      onPress={() => set('costCurrency', code)}
                    />
                  ))}
                </View>
                <TextField
                  label="Para birimi (ISO, örn. TRY)"
                  value={values.costCurrency}
                  onChangeText={(text) => set('costCurrency', text.toUpperCase().slice(0, 3))}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  maxLength={3}
                  error={shown('currency')}
                />
              </View>

              <TextField
                label="Rezervasyon kodu"
                value={values.bookingRef}
                onChangeText={(text) => set('bookingRef', text)}
                autoCapitalize="characters"
                autoCorrect={false}
              />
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
            </>
          ) : null}

          {attempted && errors.form !== undefined ? (
            <Text variant="bodySmall" tone="danger" accessibilityRole="alert">
              {errors.form}
            </Text>
          ) : null}
          {saveFailed ? (
            <Text variant="bodySmall" tone="danger" accessibilityRole="alert">
              Kaydedilemedi. Tekrar dene.
            </Text>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>

      <Dialog
        visible={confirmDiscard}
        title="Değişiklikler kaydedilmedi. Çıkılsın mı?"
        onRequestClose={() => setConfirmDiscard(false)}
        actions={[
          { label: 'Düzenlemeye dön', tone: 'primary', onPress: () => setConfirmDiscard(false) },
          { label: 'Kaydetmeden çık', tone: 'danger', onPress: onClose },
        ]}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingTop: 12,
  },
  headerButton: {
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  rowWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
});
