import { View } from 'react-native';
import { EXPENSE_CATEGORIES, type ExpenseCategory } from '@trplanner/shared';

import { PressableScale, Text, useTheme, withOpacity } from '@/ui';

import { spokenCategory } from '../expense-model';
import { EXPENSE_CATEGORY_LABELS } from '../types';
import { CATEGORY_STYLES } from './category-style';

export type CategoryChipsProps = {
  value: ExpenseCategory | null;
  onChange: (category: ExpenseCategory) => void;
  error?: string;
};

/** Seven fixed categories as a radiogroup; tapping the selected one keeps it (it is required). */
export function CategoryChips({ value, onChange, error }: CategoryChipsProps) {
  const theme = useTheme();
  return (
    <View style={{ gap: theme.space.xs }}>
      <Text variant="labelLarge" tone={error === undefined ? 'textMuted' : 'danger'}>
        Kategori
      </Text>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel="Kategori"
        style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.space.sm }}
      >
        {EXPENSE_CATEGORIES.map((category) => {
          const selected = value === category;
          const { Icon, strong } = CATEGORY_STYLES[category];
          const label = EXPENSE_CATEGORY_LABELS[category];
          return (
            <PressableScale
              key={category}
              accessibilityRole="radio"
              accessibilityLabel={spokenCategory(label)}
              accessibilityState={{ checked: selected }}
              hitSlop={{ top: 6, bottom: 6, left: 2, right: 2 }}
              onPress={() => onChange(category)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: theme.space.xs,
                minHeight: 36,
                paddingHorizontal: theme.space.md,
                borderRadius: theme.radius.full,
                borderWidth: 1,
                borderColor: selected ? theme.color.accent : theme.color.border,
                backgroundColor: selected
                  ? withOpacity(theme.color.accent, 0.1)
                  : theme.color.surfaceRaised,
              }}
            >
              <Icon size={16} color={theme.color[strong]} />
              <Text variant="labelLarge" tone={selected ? 'accent' : 'text'}>
                {label}
              </Text>
            </PressableScale>
          );
        })}
      </View>
      {categoryHint(value)}
      {error !== undefined ? (
        <Text variant="bodySmall" tone="danger" accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

function categoryHint(value: ExpenseCategory | null) {
  if (value !== 'fees') return null;
  return (
    <Text variant="bodySmall" tone="textMuted">
      vize, SIM kart, banka, bahşiş
    </Text>
  );
}
