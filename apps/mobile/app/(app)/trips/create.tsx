import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { SearchX } from 'lucide-react-native';

import { useDb } from '@/features/data/DatabaseProvider';
import {
  TIMEZONE_SUGGESTIONS,
  validateTripForm,
  type TripFormErrors,
  type TripFormValues,
} from '@/features/trips/trip-form';
import { createTrip, updateTrip, ValidationError } from '@/features/trips/trip-operations';
import { useTripDetail } from '@/features/trips/use-trips';
import {
  Banner,
  Button,
  Chip,
  EmptyState,
  ErrorState,
  Screen,
  Skeleton,
  Text,
  TextField,
  useTheme,
} from '@/ui';

function deviceTimezone(): string {
  // Only a starting suggestion for the field; the trip's zone is whatever the user confirms.
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return 'Europe/Istanbul';
  }
}

const EMPTY_FORM: TripFormValues = { name: '', startDate: '', endDate: '', timezone: '' };

export default function CreateTripScreen() {
  const { tripId } = useLocalSearchParams<{ tripId?: string }>();
  const editingId = typeof tripId === 'string' ? tripId : null;
  const router = useRouter();
  const theme = useTheme();
  const db = useDb();
  const detail = useTripDetail(editingId ?? '');

  const [values, setValues] = useState<TripFormValues>({
    ...EMPTY_FORM,
    timezone: deviceTimezone(),
  });
  const [errors, setErrors] = useState<TripFormErrors>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [prefilled, setPrefilled] = useState(false);

  const { trip } = detail;
  useEffect(() => {
    if (editingId !== null && trip !== null && !prefilled) {
      setValues({
        name: trip.name,
        startDate: trip.start_date ?? '',
        endDate: trip.end_date ?? '',
        timezone: trip.primary_timezone,
      });
      setPrefilled(true);
    }
  }, [editingId, trip, prefilled]);

  const set = (key: keyof TripFormValues) => (text: string) => {
    setValues((previous) => ({ ...previous, [key]: text }));
    setErrors((previous) => ({ ...previous, [key]: undefined }));
  };

  const save = async (): Promise<void> => {
    const result = validateTripForm(values);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      if (editingId !== null) {
        await updateTrip(db, editingId, result.value);
      } else {
        await createTrip(db, result.value);
      }
      router.back();
    } catch (reason) {
      setSaveError(
        reason instanceof ValidationError ? reason.message : 'Kaydedilemedi. Lütfen tekrar dene.',
      );
      setSaving(false);
    }
  };

  const title = editingId !== null ? 'Seyahati düzenle' : 'Yeni seyahat';

  if (editingId !== null && detail.loading) {
    return (
      <Screen edges={['left', 'right', 'bottom']}>
        <Stack.Screen options={{ title }} />
        <Skeleton shape="rect" height={56} />
        <Skeleton shape="rect" height={56} />
        <Skeleton shape="rect" height={56} />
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

  return (
    <Screen scroll edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title }} />
      {saveError !== null ? <Banner variant="error" message={saveError} /> : null}
      <TextField
        label="Seyahat adı"
        value={values.name}
        onChangeText={set('name')}
        error={errors.name}
        placeholder="Örn. Budapeşte hafta sonu"
        autoCapitalize="sentences"
        returnKeyType="next"
        maxLength={200}
      />
      <TextField
        label="Başlangıç tarihi (isteğe bağlı)"
        value={values.startDate}
        onChangeText={set('startDate')}
        error={errors.startDate}
        placeholder="YYYY-AA-GG"
        keyboardType="numbers-and-punctuation"
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="next"
      />
      <TextField
        label="Bitiş tarihi (isteğe bağlı)"
        value={values.endDate}
        onChangeText={set('endDate')}
        error={errors.endDate}
        placeholder="YYYY-AA-GG"
        keyboardType="numbers-and-punctuation"
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="next"
      />
      <TextField
        label="Saat dilimi"
        value={values.timezone}
        onChangeText={set('timezone')}
        error={errors.timezone}
        placeholder="Europe/Istanbul"
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="done"
      />
      <View style={{ gap: theme.space.sm }}>
        <Text variant="labelMedium" tone="textMuted">
          Sık kullanılanlar
        </Text>
        <View style={[styles.chips, { gap: theme.space.sm }]}>
          {TIMEZONE_SUGGESTIONS.map((zone) => (
            <Chip
              key={zone}
              label={zone}
              selected={values.timezone === zone}
              onPress={() => set('timezone')(zone)}
            />
          ))}
        </View>
      </View>
      <Button
        label={editingId !== null ? 'Kaydet' : 'Seyahat oluştur'}
        onPress={() => void save()}
        loading={saving}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
});
