import { StyleSheet, View } from 'react-native';

import {
  PressableScale,
  Sheet,
  Text,
  kindColorKey,
  kindIcon,
  useTheme,
  withOpacity,
  type ItemKind,
} from '@/ui';

// What "Ekle" can create from a day. Meal arrives with phase 7b; stays are not an item kind here
// (their check-in/out rows are derived), so the picker has its own list.
export type AddKind = 'activity' | 'note' | 'transport' | 'stay';

type Tile = { kind: AddKind; label: string; itemKind: ItemKind; hint?: string };

const TILES: readonly Tile[] = [
  { kind: 'activity', label: 'Aktivite', itemKind: 'activity' },
  { kind: 'transport', label: 'Ulaşım', itemKind: 'transport' },
  {
    kind: 'stay',
    label: 'Konaklama',
    itemKind: 'stay_event',
    hint: 'Giriş ve çıkış günlerini seçeceksin',
  },
  { kind: 'note', label: 'Not', itemKind: 'note' },
];

export type KindPickerSheetProps = {
  visible: boolean;
  onPick: (kind: AddKind) => void;
  onDismiss: () => void;
};

export function KindPickerSheet({ visible, onPick, onDismiss }: KindPickerSheetProps) {
  const theme = useTheme();
  return (
    <Sheet visible={visible} onDismiss={onDismiss} title="Ne eklemek istiyorsun?">
      <View style={[styles.grid, { gap: theme.space.md }]}>
        {TILES.map((tile) => {
          const Icon = kindIcon(tile.itemKind);
          const tint = theme.color[kindColorKey(tile.itemKind)];
          return (
            <PressableScale
              key={tile.kind}
              accessibilityRole="button"
              accessibilityLabel={tile.label}
              accessibilityHint={tile.hint}
              onPress={() => onPick(tile.kind)}
              style={[
                styles.tile,
                {
                  minHeight: 72,
                  borderRadius: theme.radius.xl,
                  borderColor: theme.color.border,
                  backgroundColor: theme.color.surface,
                  padding: theme.space.md,
                  gap: theme.space.md,
                },
              ]}
            >
              <View
                style={[
                  styles.circle,
                  { backgroundColor: withOpacity(tint, 0.15), borderRadius: theme.radius.full },
                ]}
              >
                <Icon size={20} color={tint} />
              </View>
              <Text variant="labelLarge" style={styles.label}>
                {tile.label}
              </Text>
            </PressableScale>
          );
        })}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  tile: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    // Two columns: half the row minus half the gap.
    flexBasis: '47%',
    flexGrow: 1,
  },
  circle: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  label: { flexShrink: 1 },
});
