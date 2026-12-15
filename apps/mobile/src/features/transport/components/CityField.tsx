import { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { searchCities, type City } from '@trplanner/shared';
import { ChevronRight, MapPin } from 'lucide-react-native';

import { Chip, Text, TextField, useTheme } from '@/ui';

import { choiceFromCity, type ZoneChoice } from '../transport-form';
import { cityClockLabel } from '../transport-model';

export type CityFieldProps = {
  label: string;
  value: ZoneChoice;
  /** The trip's destination cities, offered as quick choices above the search results. */
  destinations: readonly City[];
  /** Arrival: a `Aynı şehir` quick choice that copies the departure city. */
  sameAs?: ZoneChoice;
  onChange: (choice: ZoneChoice) => void;
};

// The zone of a transport endpoint always comes from a city of the bundled list (ADR 0013): there is
// no timezone input anywhere. Selecting sets the zone only; the endpoint name stays free text.
export function CityField({ label, value, destinations, sameAs, onChange }: CityFieldProps) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);

  return (
    <View style={{ gap: theme.space.xs }}>
      <Text variant="labelLarge" tone="textMuted">
        {label}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value.label}`}
        accessibilityHint="Şehir aramak için iki kez dokun"
        onPress={() => setOpen(true)}
        style={[
          styles.field,
          {
            minHeight: theme.minTouchTarget,
            borderRadius: theme.radius.lg,
            borderColor: theme.color.border,
            backgroundColor: theme.color.surface,
            paddingHorizontal: theme.space.md,
            gap: theme.space.sm,
          },
        ]}
      >
        <MapPin size={16} color={theme.color.teal} />
        <Text variant="bodyLarge" style={styles.flex}>
          {value.label}
        </Text>
        <ChevronRight size={16} color={theme.color.textMuted} />
      </Pressable>
      {open ? (
        <CityPickerModal
          title={label}
          destinations={destinations}
          sameAs={sameAs}
          onPick={(choice) => {
            setOpen(false);
            onChange(choice);
          }}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </View>
  );
}

type PickerProps = {
  title: string;
  destinations: readonly City[];
  sameAs?: ZoneChoice;
  onPick: (choice: ZoneChoice) => void;
  onClose: () => void;
};

function CityPickerModal({ title, destinations, sameAs, onPick, onClose }: PickerProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const results = useMemo(() => searchCities(query, 8), [query]);
  // Fixed at open: the clock hint should not tick while the user is choosing.
  const [now] = useState(() => Date.now());
  const trimmed = query.trim();

  return (
    <Modal
      visible
      animationType="slide"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <View style={[styles.flex, { backgroundColor: theme.color.surfaceRaised }]}>
        <View
          style={[
            styles.header,
            {
              paddingHorizontal: theme.space.lg,
              borderBottomColor: theme.color.border,
              paddingTop: 12 + insets.top,
            },
          ]}
        >
          <Text variant="titleMedium" accessibilityRole="header">
            {title}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Kapat"
            onPress={onClose}
            style={[styles.close, { minHeight: theme.minTouchTarget }]}
          >
            <Text variant="labelLarge">Kapat</Text>
          </Pressable>
        </View>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            padding: theme.space.lg,
            gap: theme.space.md,
            paddingBottom: theme.space.lg + insets.bottom,
          }}
        >
          <TextField
            label="Şehir ara"
            value={query}
            onChangeText={setQuery}
            placeholder="Örn. Budapeşte"
            autoFocus
            autoCorrect={false}
            autoCapitalize="none"
          />
          {sameAs !== undefined || destinations.length > 0 ? (
            <View style={[styles.rowWrap, { gap: theme.space.sm }]}>
              {sameAs !== undefined ? (
                <Chip label="Aynı şehir" onPress={() => onPick(sameAs)} />
              ) : null}
              {destinations.map((city) => (
                <Chip
                  key={city.id}
                  label={city.name}
                  onPress={() => onPick(choiceFromCity(city))}
                />
              ))}
            </View>
          ) : null}
          {trimmed !== '' && results.length === 0 ? (
            <Text variant="bodyMedium" tone="textMuted" accessibilityLiveRegion="polite">
              {`"${trimmed}" listede yok. Aynı saat dilimindeki büyük bir şehri seç (örn. Budapeşte).`}
            </Text>
          ) : null}
          {results.map((city) => (
            <Pressable
              key={city.id}
              accessibilityRole="button"
              accessibilityLabel={`${city.name}, ${city.countryCode}`}
              onPress={() => onPick(choiceFromCity(city))}
              style={[
                styles.result,
                {
                  minHeight: 56,
                  borderRadius: theme.radius.md,
                  paddingHorizontal: theme.space.sm,
                  gap: theme.space.md,
                },
              ]}
            >
              <View style={styles.flex}>
                <Text variant="labelLarge">{city.name}</Text>
                <Text variant="bodySmall" tone="textMuted">
                  {city.countryCode} · {cityClockLabel(city.timezone, now)}
                </Text>
              </View>
            </Pressable>
          ))}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  field: { flexDirection: 'row', alignItems: 'center', borderWidth: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingTop: 12,
  },
  close: { justifyContent: 'center', paddingHorizontal: 4 },
  rowWrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  result: { flexDirection: 'row', alignItems: 'center' },
});
