import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Check } from 'lucide-react-native';

import { ErrorState, PressableScale, Skeleton, Text, TextField, useTheme } from '@/ui';

import { foldText, type LinkOption } from '../link-options';
import { PickerModal } from './PickerModal';

export type LinkSheetProps = {
  visible: boolean;
  options: readonly LinkOption[];
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  selectedKey: string;
  onSelect: (option: LinkOption | null) => void;
  onDismiss: () => void;
  /** The "no link" row; documents call it `Bu seyahat`. */
  noneLabel?: string;
};

/** What the expense belongs to (UX spec S4.2): transport, stays, then items by day and ideas. */
export function LinkSheet({
  visible,
  options,
  loading,
  error,
  onRetry,
  selectedKey,
  onSelect,
  onDismiss,
  noneLabel = 'Bağlantı yok',
}: LinkSheetProps) {
  const theme = useTheme();
  const [query, setQuery] = useState('');
  const needle = foldText(query.trim());

  const sections = useMemo(() => {
    const matching = options.filter((o) => needle === '' || o.searchText.includes(needle));
    const bySection = new Map<string, { order: number; items: LinkOption[] }>();
    for (const option of matching) {
      const entry = bySection.get(option.section) ?? { order: option.sectionOrder, items: [] };
      entry.items.push(option);
      bySection.set(option.section, entry);
    }
    return [...bySection.entries()]
      .sort((a, b) => a[1].order - b[1].order)
      .map(([title, entry]) => ({ title, items: entry.items }));
  }, [options, needle]);

  return (
    <PickerModal visible={visible} onDismiss={onDismiss} title="Neye bağlı?">
      {loading ? (
        <Skeleton shape="text" lines={3} />
      ) : error ? (
        <ErrorState message="Kayıtlar yüklenemedi." onRetry={onRetry} retryLabel="Tekrar dene" />
      ) : (
        <View style={{ flex: 1, gap: theme.space.sm }}>
          <TextField label="Ara" value={query} onChangeText={setQuery} autoCorrect={false} />
          <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
            <Row
              label={noneLabel}
              selected={selectedKey === 'none'}
              muted
              onPress={() => onSelect(null)}
            />
            {options.length === 0 ? (
              <Text
                variant="bodyMedium"
                tone="textMuted"
                style={{ paddingVertical: theme.space.md }}
              >
                Bu seyahatte bağlanabilecek ulaşım, konaklama ya da etkinlik yok.
              </Text>
            ) : sections.length === 0 ? (
              <Text
                variant="bodyMedium"
                tone="textMuted"
                style={{ paddingVertical: theme.space.md }}
              >
                {`"${query.trim()}" ile eşleşen kayıt yok.`}
              </Text>
            ) : (
              sections.map((section) => (
                <View key={section.title}>
                  <Text
                    variant="labelLarge"
                    tone="textMuted"
                    accessibilityRole="header"
                    style={{ paddingTop: theme.space.md }}
                  >
                    {section.title}
                  </Text>
                  {section.items.map((option) => (
                    <Row
                      key={option.key}
                      label={option.title}
                      selected={selectedKey === option.key}
                      onPress={() => onSelect(option)}
                    />
                  ))}
                </View>
              ))
            )}
          </ScrollView>
        </View>
      )}
    </PickerModal>
  );
}

function Row({
  label,
  selected,
  muted = false,
  onPress,
}: {
  label: string;
  selected: boolean;
  muted?: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <PressableScale
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={[
        styles.row,
        { minHeight: 52, gap: theme.space.sm, borderBottomColor: theme.color.border },
      ]}
    >
      <Text
        variant="bodyLarge"
        tone={muted ? 'textMuted' : 'text'}
        style={styles.flex}
        numberOfLines={2}
      >
        {label}
      </Text>
      {selected ? <Check size={18} color={theme.color.accent} /> : null}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  list: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  flex: { flex: 1 },
});
