import { StyleSheet, View } from 'react-native';
import { MEAL_TYPES, type MealType } from '@trplanner/shared';

import { PressableScale, Text, useTheme, withOpacity } from '@/ui';

import { MEAL_TYPE_LABEL } from '../meal-format';

export type MealTypeChipsProps = {
  value: MealType | null;
  onChange: (value: MealType | null) => void;
};

/** Single-select chips; tapping the selected chip clears it (the meal type is optional). */
export function MealTypeChips({ value, onChange }: MealTypeChipsProps) {
  const theme = useTheme();
  return (
    <View style={{ gap: theme.space.xs }}>
      <Text variant="labelLarge" tone="textMuted">
        Öğün
      </Text>
      <View accessibilityRole="radiogroup" style={[styles.wrap, { gap: theme.space.sm }]}>
        {MEAL_TYPES.map((type) => {
          const selected = value === type;
          return (
            <PressableScale
              key={type}
              accessibilityRole="radio"
              accessibilityLabel={MEAL_TYPE_LABEL[type]}
              accessibilityState={{ checked: selected, selected }}
              onPress={() => onChange(selected ? null : type)}
              style={[
                styles.chip,
                {
                  minHeight: theme.minTouchTarget,
                  minWidth: theme.minTouchTarget,
                  paddingHorizontal: theme.space.md,
                  borderRadius: theme.radius.sm,
                  backgroundColor: withOpacity(theme.color.kindMeal, selected ? 0.3 : 0.15),
                  borderColor: selected ? theme.color.kindMealStrong : 'transparent',
                },
              ]}
            >
              <Text variant="labelMedium">{MEAL_TYPE_LABEL[type]}</Text>
            </PressableScale>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  chip: { alignItems: 'center', justifyContent: 'center', borderWidth: 1.5 },
});
