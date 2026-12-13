import { StyleSheet, View } from 'react-native';

import {
  PressableScale,
  Sheet,
  Text,
  kindColorKey,
  kindIcon,
  kindIconColorKey,
  useTheme,
  withOpacity,
  type ItemKind,
} from '@/ui';

// What "Ekle" can create. Stays are not an item kind here (their check-in/out rows are derived),
// so the picker has its own list.
export type AddKind = 'activity' | 'meal' | 'note' | 'transport' | 'stay';

type Tile = { kind: AddKind; label: string; itemKind: ItemKind; hint?: string };

const TILES: readonly Tile[] = [
  { kind: 'activity', label: 'Aktivite', itemKind: 'activity' },
  { kind: 'meal', label: 'Yeme & içme', itemKind: 'meal' },
  { kind: 'transport', label: 'Ulaşım', itemKind: 'transport' },
  {
    kind: 'stay',
    label: 'Konaklama',
    itemKind: 'stay_event',
    hint: 'Giriş ve çıkış günlerini seçeceksin',
  },
  { kind: 'note', label: 'Not', itemKind: 'note' },
];

/** Transport and stays need dates, so Fikirler (no day) only offers these. */
const IDEA_KINDS: readonly AddKind[] = ['activity', 'meal', 'note'];

export type KindPickerSheetProps = {
  visible: boolean;
  /** Fikirler view: hides the kinds that need a date. */
  ideas?: boolean;
  onPick: (kind: AddKind) => void;
  onDismiss: () => void;
};

export function KindPickerSheet({
  visible,
  ideas = false,
  onPick,
  onDismiss,
}: KindPickerSheetProps) {
  const theme = useTheme();
  const tiles = ideas ? TILES.filter((tile) => IDEA_KINDS.includes(tile.kind)) : TILES;
  return (
    <Sheet visible={visible} onDismiss={onDismiss} title="Ne eklemek istiyorsun?">
      <View style={[styles.grid, { gap: theme.space.md }]}>
        {tiles.map((tile) => {
          const Icon = kindIcon(tile.itemKind);
          const tint = theme.color[kindColorKey(tile.itemKind)];
          const iconColor = theme.color[kindIconColorKey(tile.itemKind)];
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
                <Icon size={20} color={iconColor} />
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
