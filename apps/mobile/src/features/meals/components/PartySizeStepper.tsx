import { StyleSheet, View } from 'react-native';
import { Minus, Plus } from 'lucide-react-native';
import { MEAL_PARTY_SIZE_MAX } from '@trplanner/shared';

import { PressableScale, Text, useTheme } from '@/ui';

import { partySizeLabel } from '../meal-format';

export type PartySizeStepperProps = {
  /** '' = not specified. */
  value: string;
  onChange: (value: string) => void;
};

/** 1-30 with 44pt buttons; `-` at 1 goes back to "not specified" (the field is optional). */
export function PartySizeStepper({ value, onChange }: PartySizeStepperProps) {
  const theme = useTheme();
  const size = value === '' ? null : Number(value);
  const display = size === null ? 'Belirtilmedi' : partySizeLabel(size);

  const decrement = (): void => {
    if (size === null) return;
    onChange(size <= 1 ? '' : String(size - 1));
  };
  const increment = (): void => {
    if (size === null) onChange('1');
    else if (size < MEAL_PARTY_SIZE_MAX) onChange(String(size + 1));
  };

  const button = (
    label: string,
    onPress: () => void,
    disabled: boolean,
    glyph: 'minus' | 'plus',
  ) => {
    const Icon = glyph === 'minus' ? Minus : Plus;
    return (
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={onPress}
        style={[
          styles.button,
          {
            width: theme.minTouchTarget,
            height: theme.minTouchTarget,
            borderRadius: theme.radius.full,
            borderColor: theme.color.border,
            backgroundColor: theme.color.surfaceRaised,
            opacity: disabled ? 0.4 : 1,
          },
        ]}
      >
        <Icon size={18} color={theme.color.text} />
      </PressableScale>
    );
  };

  return (
    <View style={{ gap: theme.space.xs }}>
      <Text variant="labelLarge" tone="textMuted">
        Kişi sayısı
      </Text>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Kişi sayısı"
        accessibilityValue={{ text: display }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === 'increment') increment();
          else if (event.nativeEvent.actionName === 'decrement') decrement();
        }}
        style={[styles.row, { gap: theme.space.md }]}
      >
        {button('Kişi sayısını azalt', decrement, size === null, 'minus')}
        <Text variant="titleMedium" style={styles.value}>
          {display}
        </Text>
        {button('Kişi sayısını artır', increment, size === MEAL_PARTY_SIZE_MAX, 'plus')}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  button: { alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  value: { minWidth: 96, textAlign: 'center' },
});
