import { StyleSheet, View } from 'react-native';

import { PressableScale, Text, useTheme } from '@/ui';

export type SegmentOption<T extends string> = {
  value: T;
  label: string;
  /** Muted second line (the anchor's time in the editor). */
  caption?: string;
  disabled?: boolean;
  /** Spoken label when it differs from `label` (`Çıkış, saat yok, devre dışı`). */
  accessibilityLabel?: string;
};

export type SegmentedControlProps<T extends string> = {
  /** Names the radiogroup for screen readers. */
  label: string;
  value: T;
  options: readonly SegmentOption<T>[];
  onChange: (value: T) => void;
};

/** Two or three exclusive choices as a radiogroup; every segment is a 44pt target. */
export function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onChange,
}: SegmentedControlProps<T>) {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={[
        styles.group,
        {
          borderColor: theme.color.border,
          borderRadius: theme.radius.md,
          backgroundColor: theme.color.surface,
        },
      ]}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <PressableScale
            key={option.value}
            accessibilityRole="radio"
            accessibilityLabel={option.accessibilityLabel ?? option.label}
            accessibilityState={{ selected, disabled: option.disabled === true }}
            disabled={option.disabled === true}
            restOpacity={option.disabled === true ? 0.4 : 1}
            onPress={() => onChange(option.value)}
            style={[
              styles.segment,
              {
                minHeight: theme.minTouchTarget,
                borderRadius: theme.radius.sm,
                paddingHorizontal: theme.space.sm,
                backgroundColor: selected ? theme.color.surfaceRaised : 'transparent',
                borderColor: selected ? theme.color.accent : 'transparent',
              },
            ]}
          >
            <Text variant="labelLarge">{option.label}</Text>
            {option.caption !== undefined ? (
              <Text variant="bodySmall" tone="textMuted">
                {option.caption}
              </Text>
            ) : null}
          </PressableScale>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { flexDirection: 'row', borderWidth: StyleSheet.hairlineWidth, padding: 2, gap: 2 },
  segment: { flex: 1, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5 },
});
