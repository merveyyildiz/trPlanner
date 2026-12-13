import { StyleSheet, View } from 'react-native';
import {
  Bed,
  MapPin,
  NotebookText,
  Plane,
  Ticket,
  Utensils,
  type LucideIcon,
} from 'lucide-react-native';

import { kindColorKey, kindIconColorKey, useTheme, withOpacity, type ItemKind } from '../theme';
import { PressableScale } from './PressableScale';
import { Text } from './Text';

export type ChipProps = {
  label: string;
  kind?: ItemKind;
  icon?: LucideIcon;
  selected?: boolean;
  onPress?: () => void;
};

const ICON_SIZE = 16;
// The chip is visually ~32pt; hitSlop pads the touch area to the 44pt minimum.
const HIT_SLOP = { top: 6, bottom: 6, left: 4, right: 4 } as const;

export function kindIcon(kind: ItemKind): LucideIcon {
  switch (kind) {
    case 'meal':
      return Utensils;
    case 'transport':
      return Plane;
    case 'stay_event':
      return Bed;
    case 'place':
      return MapPin;
    case 'activity':
      return Ticket;
    case 'note':
      return NotebookText;
    default: {
      const unreachable: never = kind;
      return unreachable;
    }
  }
}

export function Chip({ label, kind, icon, selected = false, onPress }: ChipProps) {
  const theme = useTheme();
  const tint = kind !== undefined ? theme.color[kindColorKey(kind)] : theme.color.textMuted;
  const iconColor =
    kind !== undefined ? theme.color[kindIconColorKey(kind)] : theme.color.textMuted;
  const Icon = icon ?? (kind !== undefined ? kindIcon(kind) : undefined);

  const containerStyle = [
    styles.chip,
    {
      minHeight: theme.space.xxl,
      minWidth: theme.minTouchTarget,
      paddingHorizontal: theme.space.md,
      gap: theme.space.xs,
      borderRadius: theme.radius.sm,
      backgroundColor: withOpacity(tint, selected ? 0.3 : 0.15),
      borderColor: selected ? tint : 'transparent',
    },
  ];

  // Label stays neutral text colour for contrast; kind is conveyed by icon, tint and label.
  const content = (
    <>
      {Icon !== undefined ? <Icon size={ICON_SIZE} color={iconColor} strokeWidth={2} /> : null}
      <Text variant="labelMedium">{label}</Text>
    </>
  );

  if (onPress === undefined) {
    return (
      <View accessible accessibilityLabel={label} style={containerStyle}>
        {content}
      </View>
    );
  }

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      hitSlop={HIT_SLOP}
      onPress={onPress}
      style={containerStyle}
    >
      {content}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderWidth: 1.5,
  },
});
