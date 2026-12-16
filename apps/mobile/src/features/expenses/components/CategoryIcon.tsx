import { View } from 'react-native';
import type { ExpenseCategory } from '@trplanner/shared';

import { useTheme, withOpacity } from '@/ui';

import { CATEGORY_STYLES } from './category-style';

export type CategoryIconProps = {
  category: ExpenseCategory;
  size?: number;
  shape?: 'circle' | 'square';
};

/** Decorative: the category label always sits next to it, so it is hidden from screen readers. */
export function CategoryIcon({ category, size = 40, shape = 'circle' }: CategoryIconProps) {
  const theme = useTheme();
  const { Icon, strong, tint } = CATEGORY_STYLES[category];
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: size,
        height: size,
        borderRadius: shape === 'circle' ? size / 2 : Math.round(size / 3),
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: withOpacity(theme.color[tint], 0.15),
      }}
    >
      <Icon size={Math.round(size / 2)} color={theme.color[strong]} />
    </View>
  );
}
