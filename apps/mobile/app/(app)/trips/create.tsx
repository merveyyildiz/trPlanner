import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import DateTimePicker, {
  DateTimePickerAndroid,
  type DateTimePickerChangeEvent,
} from '@react-native-community/datetimepicker';
import type { City } from '@trplanner/shared';
import {
  Calendar,
  CalendarCheck,
  Clock,
  Compass,
  ImagePlus,
  MapPin,
  Pencil,
  Rocket,
  SearchX,
} from 'lucide-react-native';

import { useDb } from '@/features/data/DatabaseProvider';
import {
  cityOfDestination,
  searchCityOptions,
  validateTripForm,
  type TripFormErrors,
  type TripFormValues,
} from '@/features/trips/trip-form';
import {
  listCovers,
  pickCover,
  removeCover,
  saveCover,
  type PickedCover,
} from '@/features/trips/cover-store';
import { createTrip, updateTrip, ValidationError } from '@/features/trips/trip-operations';
import { parseIsoDate, pickerStartDate, toIsoDate } from '@/features/trips/date-picker';
import { useTripDetail } from '@/features/trips/use-trips';
import {
  Banner,
  EmptyState,
  ErrorState,
  PressableScale,
  Screen,
  Skeleton,
  Text,
  useTheme,
} from '@/ui';
import type { Theme } from '@/ui';

// Stitch design tokens, now derived from the app theme so the screen follows light and dark mode.
function stitchTokens(theme: Theme) {
  const c = theme.color;
  return {
    coral: c.accentDecor,
    primary: c.accent,
    teal: c.teal,
    tealContainer: c.teal,
    onSurface: c.text,
    onSurfaceVariant: c.textMuted,
    outline: c.outline,
    outlineVariant: c.border,
    surfaceLowest: c.surface,
    surfaceHighest: c.border,
    error: c.danger,
    onCoral: c.accentText,
    radiusXl: 12,
    radiusFull: 9999,
    shadow: {
      shadowColor: '#1E2A4A',
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.06,
      shadowRadius: 24,
      elevation: 3,
    },
    coralShadow: {
      shadowColor: '#ff6b5b',
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.35,
      shadowRadius: 18,
      elevation: 6,
    },
  } as const;
}

function useStitch() {
  const theme = useTheme();
  return useMemo(() => stitchTokens(theme), [theme]);
}

// RN Web passes unknown props/styles to the DOM, so we can set web-only attributes this way.
const noOutline = { outlineStyle: 'none' } as Record<string, string>;

/**
 * Web-only: a real `<input type="date">` so the browser shows its native date picker.
 * RN Web intercepts React.createElement and strips standard DOM event handlers, so we
 * use an uncontrolled input (defaultValue) with DOM event listeners and ref-based sync.
 */
function WebDateInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const S = useStitch();
  const ref = useRef<HTMLInputElement | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  // Keep DOM value in sync when React state changes (e.g. prefill from existing trip).
  useEffect(() => {
    if (ref.current && ref.current.value !== value) {
      ref.current.value = value;
    }
  }, [value]);

  // Native DOM listener — the only reliable way to capture date picker changes in RN Web.
  useEffect(() => {
    const el = ref.current;
    if (el == null) return;
    const handle = () => onChangeRef.current(el.value);
    el.addEventListener('change', handle);
    el.addEventListener('input', handle);
    return () => {
      el.removeEventListener('change', handle);
      el.removeEventListener('input', handle);
    };
  }, []);

  return React.createElement('input', {
    ref,
    type: 'date',
    defaultValue: value,
    style: {
      flex: 1,
      border: 'none',
      outline: 'none',
      background: 'transparent',
      fontSize: 14,
      fontWeight: 600,
      color: S.onSurface,
      fontFamily: 'System, -apple-system, sans-serif',
      padding: 0,
      cursor: 'pointer',
    },
  } as Record<string, unknown>);
}

/**
 * Date card: the browser's date input on web; on mobile a text field plus a calendar button that
 * opens the system date picker (Android dialog, iOS inline). Typing a date still works.
 */
function DateCard({
  label,
  value,
  onChange,
  error,
  icon,
  fallbackDate = null,
  minimumDate,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  icon: React.ReactNode;
  /** Where the picker opens when the field is empty (the end card opens on the start date). */
  fallbackDate?: string | null;
  minimumDate?: Date;
}) {
  const S = useStitch();
  const hasError = error !== undefined && error.length > 0;
  const [iosOpen, setIosOpen] = useState(false);

  // onValueChange only fires for a real selection; dismissing the dialog changes nothing.
  const onPicked = (_event: DateTimePickerChangeEvent, date: Date): void => {
    onChange(toIsoDate(date));
  };

  const openPicker = (): void => {
    const start = pickerStartDate(value, fallbackDate);
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: start,
        mode: 'date',
        minimumDate,
        onValueChange: onPicked,
      });
    } else {
      setIosOpen((open) => !open);
    }
  };

  return (
    <View
      style={[
        styles.dateCard,
        S.shadow,
        {
          borderColor: hasError ? S.error : S.surfaceHighest,
          backgroundColor: S.surfaceLowest,
        },
      ]}
    >
      <Text style={[styles.dateLabel, { color: S.outline }]}>{label}</Text>
      <View style={styles.dateCardRow}>
        {Platform.OS === 'web' ? (
          <WebDateInput value={value} onChange={onChange} />
        ) : (
          <>
            <TextInput
              value={value}
              onChangeText={onChange}
              placeholder="YYYY-AA-GG"
              placeholderTextColor={S.outline}
              style={[styles.dateValue, { color: S.onSurface, flex: 1 }, noOutline]}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${label} tarihini takvimden seç`}
              onPress={openPicker}
              hitSlop={8}
              style={styles.calendarButton}
            >
              {icon}
            </Pressable>
          </>
        )}
      </View>
      {Platform.OS === 'ios' && iosOpen ? (
        <DateTimePicker
          value={pickerStartDate(value, fallbackDate)}
          mode="date"
          display="inline"
          minimumDate={minimumDate}
          onValueChange={onPicked}
        />
      ) : null}
      {hasError ? (
        <Text variant="bodySmall" style={{ color: S.error }}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

function computeDayCount(start: string, end: string): number | null {
  if (start.length === 0 || end.length === 0) return null;
  const s = new Date(start);
  const e = new Date(end);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return null;
  const diff = Math.round((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24));
  return diff >= 0 ? diff + 1 : null;
}

/** Stitch-style input: rounded-xl box, right-side icon, card shadow. */
function StitchInput({
  label,
  value,
  onChangeText,
  placeholder,
  error,
  rightIcon,
  ...rest
}: {
  label: string;
  value: string;
  onChangeText: (t: string) => void;
  placeholder: string;
  error?: string;
  rightIcon: React.ReactNode;
  keyboardType?: 'default' | 'numbers-and-punctuation';
  autoCapitalize?: 'none' | 'sentences';
  autoCorrect?: boolean;
  returnKeyType?: 'next' | 'done';
  maxLength?: number;
}) {
  const S = useStitch();
  const hasError = error !== undefined && error.length > 0;
  const borderColor = hasError ? S.error : S.surfaceHighest;

  return (
    <View style={{ gap: 8 }}>
      {label.length > 0 ? (
        <Text variant="labelMedium" style={{ color: S.onSurface, fontWeight: '600' }}>
          {label}
        </Text>
      ) : null}
      <View
        style={[
          styles.inputBox,
          S.shadow,
          { borderColor, borderRadius: S.radiusXl, backgroundColor: S.surfaceLowest },
        ]}
      >
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={S.outline}
          style={[styles.inputText, { color: S.onSurface }, noOutline]}
          {...rest}
        />
        <View style={styles.inputIcon}>{rightIcon}</View>
      </View>
      {hasError ? (
        <Text variant="bodySmall" style={{ color: S.error }}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const EMPTY_FORM: TripFormValues = { name: '', startDate: '', endDate: '', city: null };

export default function CreateTripScreen() {
  const S = useStitch();
  const { tripId } = useLocalSearchParams<{ tripId?: string }>();
  const editingId = typeof tripId === 'string' ? tripId : null;
  const router = useRouter();
  const db = useDb();
  const detail = useTripDetail(editingId ?? '');

  const [values, setValues] = useState<TripFormValues>(EMPTY_FORM);
  const [cityQuery, setCityQuery] = useState('');
  const [errors, setErrors] = useState<TripFormErrors>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [prefilled, setPrefilled] = useState(false);
  // `keep` leaves the stored picture alone; `picked` replaces it on save; `removed` deletes it.
  const [cover, setCover] = useState<
    { kind: 'keep' } | { kind: 'picked'; picked: PickedCover } | { kind: 'removed' }
  >({ kind: 'keep' });
  const [coverError, setCoverError] = useState<string | null>(null);
  const storedCover = useMemo(
    () => (editingId === null ? null : (listCovers()[editingId] ?? null)),
    [editingId],
  );
  const coverPreview =
    cover.kind === 'picked' ? cover.picked.uri : cover.kind === 'removed' ? null : storedCover;

  const { trip } = detail;
  const cityOptions = useMemo(() => searchCityOptions(cityQuery), [cityQuery]);
  useEffect(() => {
    if (editingId !== null && trip !== null && !prefilled) {
      setValues({
        name: trip.name,
        startDate: trip.start_date ?? '',
        endDate: trip.end_date ?? '',
        city: cityOfDestination(detail.destinations[0]),
      });
      setPrefilled(true);
    }
  }, [editingId, trip, prefilled, detail.destinations]);

  const dayCount = useMemo(
    () => computeDayCount(values.startDate, values.endDate),
    [values.startDate, values.endDate],
  );

  const set = (key: 'name' | 'startDate' | 'endDate') => (text: string) => {
    setValues((previous) => ({ ...previous, [key]: text }));
    setErrors((previous) => ({ ...previous, [key]: undefined }));
  };

  const save = async (): Promise<void> => {
    const result = validateTripForm(values, editingId !== null ? 'edit' : 'create');
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const { name, startDate, endDate, city } = result.value;
      const destination =
        city === null
          ? undefined
          : { name: city.name, countryCode: city.countryCode, timezone: city.timezone };
      let savedId = editingId;
      if (editingId !== null) {
        // Existing days keep their own timezones; only the trip and its first destination follow.
        await updateTrip(db, editingId, {
          name,
          startDate,
          endDate,
          ...(city === null ? {} : { primaryTimezone: city.timezone, destination }),
        });
      } else if (city !== null) {
        savedId = await createTrip(db, {
          name,
          startDate,
          endDate,
          primaryTimezone: city.timezone,
          destination,
        });
      }
      if (savedId !== null) {
        // The trip is saved; a picture that fails to copy must not turn that into an error.
        try {
          if (cover.kind === 'picked') await saveCover(savedId, cover.picked);
          else if (cover.kind === 'removed') removeCover(savedId);
        } catch {
          // The trip keeps the default picture; the user can pick again from the edit screen.
        }
      }
      router.back();
    } catch (reason) {
      setSaveError(
        reason instanceof ValidationError ? reason.message : 'Kaydedilemedi. Lütfen tekrar dene.',
      );
      setSaving(false);
    }
  };

  const chooseCover = async (): Promise<void> => {
    setCoverError(null);
    try {
      const result = await pickCover();
      if (result.kind === 'picked') setCover({ kind: 'picked', picked: result.cover });
      else if (result.kind === 'rejected') {
        setCoverError(
          result.reason === 'too-large'
            ? 'Resim en fazla 10 MB olabilir.'
            : 'Yalnızca resim dosyası seçebilirsin.',
        );
      }
    } catch {
      setCoverError('Resim seçilemedi. Lütfen tekrar dene.');
    }
  };

  const chooseCity = (city: City | null): void => {
    setValues((previous) => ({ ...previous, city }));
    setErrors((previous) => ({ ...previous, city: undefined }));
    setCityQuery('');
  };

  const title = editingId !== null ? 'Seyahati düzenle' : 'Yeni seyahat';

  // ── Loading / Error / Not-found ──
  if (editingId !== null && detail.loading) {
    return (
      <Screen edges={['left', 'right', 'bottom']}>
        <Stack.Screen options={{ title }} />
        <View style={{ gap: 16, padding: 20 }}>
          <Skeleton shape="rect" height={80} />
          <Skeleton shape="rect" height={56} />
          <Skeleton shape="rect" height={56} />
          <Skeleton shape="rect" height={56} />
        </View>
      </Screen>
    );
  }
  if (editingId !== null && detail.error !== null) {
    return (
      <Screen edges={['left', 'right', 'bottom']}>
        <Stack.Screen options={{ title }} />
        <ErrorState message="Seyahat cihazdan okunamadı." onRetry={detail.refresh} />
      </Screen>
    );
  }
  if (editingId !== null && trip === null) {
    return (
      <Screen edges={['left', 'right', 'bottom']}>
        <Stack.Screen options={{ title }} />
        <EmptyState
          icon={SearchX}
          title="Seyahat bulunamadı"
          description="Bu seyahat silinmiş olabilir."
          action={{ label: 'Geri dön', onPress: () => router.back() }}
        />
      </Screen>
    );
  }

  // ── Main form ──
  return (
    <Screen scroll edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title }} />

      <View style={{ gap: 24, paddingTop: 8 }}>
        {/* ── Hero ── */}
        <View style={{ gap: 4 }}>
          <View style={[styles.badge, { backgroundColor: S.coral + '18' }]}>
            <Compass size={14} color={S.coral} strokeWidth={2.5} />
            <Text variant="labelSmall" style={[styles.badgeText, { color: S.coral }]}>
              {editingId !== null ? 'Seyahatini güncelle' : 'Unutulmaz bir yolculuğa başla'}
            </Text>
          </View>
          <Text variant="displayLarge" style={{ color: S.onSurface }}>
            {editingId !== null ? 'Seyahati Düzenle' : 'Seyahatini Planla'}
          </Text>
          <Text variant="bodyMedium" style={{ color: S.onSurfaceVariant }}>
            Rotanı oluşturmak için aşağıdaki bilgileri doldur.
          </Text>
        </View>

        {/* Error */}
        {saveError !== null ? <Banner variant="error" message={saveError} /> : null}

        {/* ── Trip Name ── */}
        <StitchInput
          label="Seyahat adı"
          value={values.name}
          onChangeText={set('name')}
          error={errors.name}
          placeholder="Örn. Budapeşte hafta sonu"
          autoCapitalize="sentences"
          returnKeyType="next"
          maxLength={200}
          rightIcon={<Pencil size={18} color={S.outline} />}
        />

        {/* ── Destination city (ADR 0013: the timezone comes from it) ── */}
        <View style={{ gap: 8 }}>
          {values.city !== null ? (
            <View style={{ gap: 8 }}>
              <Text variant="labelMedium" style={{ color: S.onSurface, fontWeight: '600' }}>
                Nereye?
              </Text>
              <View
                style={[
                  styles.selectedCity,
                  S.shadow,
                  { borderColor: S.surfaceHighest, backgroundColor: S.surfaceLowest },
                ]}
              >
                <MapPin size={18} color={S.coral} />
                <Text variant="bodyMedium" style={{ color: S.onSurface, flex: 1 }}>
                  {values.city.name} · {values.city.countryCode}
                </Text>
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel="Şehri değiştir"
                  onPress={() => chooseCity(null)}
                  style={styles.changeCity}
                >
                  <Text variant="labelMedium" style={{ color: S.primary, fontWeight: '700' }}>
                    Değiştir
                  </Text>
                </PressableScale>
              </View>
            </View>
          ) : (
            <>
              <StitchInput
                label="Nereye?"
                value={cityQuery}
                onChangeText={setCityQuery}
                error={errors.city}
                placeholder="Şehir ara (örn. Roma)"
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="done"
                rightIcon={<MapPin size={18} color={S.coral} />}
              />
              {editingId !== null && trip !== null && cityQuery.trim().length === 0 ? (
                <Text variant="bodySmall" style={{ color: S.onSurfaceVariant }}>
                  Şehir listede yok; mevcut saat dilimi korunuyor ({trip.primary_timezone}).
                </Text>
              ) : null}
              {cityQuery.trim().length > 0 && cityOptions.length === 0 ? (
                <Text variant="bodyMedium" style={{ color: S.onSurfaceVariant }}>
                  Şehir bulunamadı
                </Text>
              ) : null}
              {cityOptions.map((city) => (
                <Pressable
                  key={city.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${city.name}, ${city.countryCode}`}
                  onPress={() => chooseCity(city)}
                  style={[
                    styles.cityOption,
                    { borderColor: S.surfaceHighest, backgroundColor: S.surfaceLowest },
                  ]}
                >
                  <Text variant="bodyMedium" style={{ color: S.onSurface, flex: 1 }}>
                    {city.name}
                  </Text>
                  <Text variant="labelSmall" style={{ color: S.onSurfaceVariant }}>
                    {city.countryCode}
                  </Text>
                </Pressable>
              ))}
            </>
          )}
        </View>

        {/* ── Travel Dates ── */}
        <View style={{ gap: 8 }}>
          <View style={styles.dateHeader}>
            <Text variant="labelMedium" style={{ color: S.onSurface, fontWeight: '600' }}>
              Seyahat tarihleri
            </Text>
            {dayCount !== null ? (
              <View style={[styles.dayBadge, { backgroundColor: S.tealContainer + '33' }]}>
                <Clock size={13} color={S.teal} strokeWidth={2.5} />
                <Text variant="labelSmall" style={{ color: S.teal, fontWeight: '600' }}>
                  {dayCount} gün
                </Text>
              </View>
            ) : null}
          </View>

          <View style={styles.dateRow}>
            <DateCard
              label="Başlangıç"
              value={values.startDate}
              onChange={set('startDate')}
              error={errors.startDate}
              icon={<Calendar size={18} color={S.coral} />}
            />
            <DateCard
              label="Bitiş"
              value={values.endDate}
              onChange={set('endDate')}
              error={errors.endDate}
              icon={<CalendarCheck size={18} color={S.coral} />}
              fallbackDate={values.startDate === '' ? null : values.startDate}
              minimumDate={parseIsoDate(values.startDate) ?? undefined}
            />
          </View>
        </View>

        {/* ── Cover (this phone only) ── */}
        {Platform.OS === 'web' ? null : (
          <View style={{ gap: 8 }}>
            <Text variant="labelMedium" style={{ color: S.onSurface, fontWeight: '600' }}>
              Kapak resmi
            </Text>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={
                coverPreview === null ? 'Kapak resmi seç' : 'Kapak resmini değiştir'
              }
              onPress={() => void chooseCover()}
              style={[
                styles.coverBox,
                S.shadow,
                { borderColor: S.surfaceHighest, backgroundColor: S.surfaceLowest },
              ]}
            >
              {coverPreview === null ? (
                <View style={styles.coverEmpty}>
                  <ImagePlus size={24} color={S.coral} />
                  <Text variant="labelMedium" style={{ color: S.onSurfaceVariant }}>
                    Resim seç (isteğe bağlı)
                  </Text>
                </View>
              ) : (
                <Image
                  source={{ uri: coverPreview }}
                  style={styles.coverImage}
                  resizeMode="cover"
                />
              )}
            </PressableScale>
            {coverPreview !== null ? (
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel="Kapak resmini kaldır"
                onPress={() => setCover({ kind: 'removed' })}
                style={styles.changeCity}
              >
                <Text variant="labelMedium" style={{ color: S.primary, fontWeight: '700' }}>
                  Kaldır
                </Text>
              </PressableScale>
            ) : null}
            <Text
              variant="bodySmall"
              style={{ color: coverError === null ? S.onSurfaceVariant : S.error }}
            >
              {coverError ?? 'Resim yalnızca bu telefonda saklanır, diğer cihazlara eşitlenmez.'}
            </Text>
          </View>
        )}

        {/* ── CTA ── */}
        <View style={{ paddingTop: 8, paddingBottom: 24 }}>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={editingId !== null ? 'Kaydet' : 'Seyahat oluştur'}
            accessibilityState={{ disabled: saving, busy: saving }}
            disabled={saving}
            onPress={() => void save()}
            style={[styles.ctaButton, S.coralShadow, { backgroundColor: S.coral }]}
          >
            <Text variant="labelLarge" style={[styles.ctaText, { color: S.onCoral }]}>
              {editingId !== null ? 'Kaydet' : 'Seyahat oluştur'}
            </Text>
            <Rocket size={20} color={S.onCoral} />
          </PressableScale>
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  /* Badge */
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 9999,
    gap: 6,
  },
  badgeText: {
    textTransform: 'uppercase',
    letterSpacing: 1,
    fontWeight: '700',
  },

  /* Input */
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 48,
    borderWidth: 1,
    paddingHorizontal: 16,
  },
  inputText: {
    flex: 1,
    height: 48,
    fontSize: 14,
    lineHeight: 22,
  },
  inputIcon: {
    marginLeft: 12,
  },

  /* Dates */
  dateHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dayBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 9999,
    gap: 4,
  },
  dateRow: {
    flexDirection: 'row',
    gap: 12,
  },
  dateCard: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 4,
    position: 'relative',
    overflow: 'hidden',
  },
  dateLabel: {
    fontSize: 11,
    lineHeight: 16,
    fontWeight: '700',
    letterSpacing: 1.5,
    textTransform: 'uppercase',
  },
  dateCardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  calendarButton: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  dateValue: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
  },

  /* City */
  selectedCity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 48,
    paddingLeft: 16,
    borderWidth: 1,
    borderRadius: 12,
  },
  changeCity: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cityOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 48,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
  },

  /* Cover */
  coverBox: {
    height: 140,
    borderWidth: 1,
    borderRadius: 12,
    borderStyle: 'dashed',
    overflow: 'hidden',
  },
  coverEmpty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6 },
  coverImage: { width: '100%', height: '100%' },

  /* CTA */
  ctaButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 48,
    borderRadius: 9999,
    gap: 8,
  },
  ctaText: {
    fontWeight: '700',
    letterSpacing: 0.5,
  },
});
