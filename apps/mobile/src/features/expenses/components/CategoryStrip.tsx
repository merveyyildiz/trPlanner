import { ScrollView, StyleSheet, View } from 'react-native';
import { ArrowRight } from 'lucide-react-native';
import type { ExpenseCategory } from '@trplanner/shared';

import { BRAND_ORANGE } from '@/features/itinerary/brand';
import { formatMoney } from '@/features/itinerary/item-format';
import { PressableScale, Text, useTheme, withOpacity } from '@/ui';

import { categoryShares, formatPercent } from '../category-shares';
import { spokenCategory, spokenMoney } from '../expense-model';
import { expenseCategoryLabel, type Expense } from '../types';
import { CATEGORY_STYLES } from './category-style';
import { CategoryIcon } from './CategoryIcon';

export type CategoryStripProps = {
  expenses: readonly Expense[];
  /** The currency the shares are computed in (the largest block; amounts are never converted). */
  currency: string;
  onDetails: () => void;
  onSelectCategory: (category: ExpenseCategory) => void;
};

/** Stacked share bar and one card per category, inside a single currency. */
export function CategoryStrip({
  expenses,
  currency,
  onDetails,
  onSelectCategory,
}: CategoryStripProps) {
  const theme = useTheme();
  const shares = categoryShares(expenses, currency);
  if (shares.length === 0) return null;
  return (
    <View style={{ paddingTop: theme.space.lg, gap: theme.space.md }}>
      <View style={[styles.between, { paddingHorizontal: theme.space.lg }]}>
        <Text variant="titleMedium" accessibilityRole="header">
          Kategoriye göre · {currency}
        </Text>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="Kategori ayrıntıları"
          onPress={onDetails}
          style={[styles.details, { minHeight: theme.minTouchTarget, gap: theme.space.xs }]}
        >
          <Text variant="labelLarge" style={{ color: theme.color.teal }}>
            Ayrıntılar
          </Text>
          <ArrowRight size={16} color={theme.color.teal} />
        </PressableScale>
      </View>

      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[styles.bar, { marginHorizontal: theme.space.lg }]}
      >
        {shares.map((share) => (
          <View
            key={share.category}
            style={{
              flex: share.minor,
              backgroundColor: theme.color[CATEGORY_STYLES[share.category].strong],
            }}
          />
        ))}
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: theme.space.lg, gap: theme.space.md }}
      >
        {shares.map((share) => {
          const label = expenseCategoryLabel(share.category);
          return (
            <PressableScale
              key={share.category}
              accessibilityRole="button"
              accessibilityLabel={`${spokenCategory(label)}, ${spokenMoney(share.minor, currency)}, yüzde ${share.percent}. Harcamaları gör`}
              onPress={() => onSelectCategory(share.category)}
              style={[
                styles.card,
                {
                  minWidth: 150,
                  padding: theme.space.md,
                  gap: theme.space.sm,
                  borderRadius: theme.radius.xl,
                  borderColor: withOpacity(BRAND_ORANGE, 0.3),
                  backgroundColor: theme.color.surfaceRaised,
                },
              ]}
            >
              <View style={styles.between}>
                <CategoryIcon category={share.category} size={36} shape="square" />
                <View
                  style={[
                    styles.percent,
                    {
                      borderRadius: theme.radius.md,
                      backgroundColor: withOpacity(BRAND_ORANGE, 0.12),
                    },
                  ]}
                >
                  <Text variant="labelSmall">{formatPercent(share.percent)}</Text>
                </View>
              </View>
              <View>
                <Text variant="bodySmall" tone="textMuted" numberOfLines={1}>
                  {label}
                </Text>
                <Text variant="titleMedium" style={{ fontVariant: ['tabular-nums'] }}>
                  {formatMoney(share.minor, currency)}
                </Text>
              </View>
            </PressableScale>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  details: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  bar: { flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden', gap: 2 },
  card: { borderWidth: 1 },
  percent: { paddingHorizontal: 8, paddingVertical: 2 },
});
