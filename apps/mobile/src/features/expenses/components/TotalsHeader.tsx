import { StyleSheet, View } from 'react-native';

import { BRAND_ORANGE } from '@/features/itinerary/brand';
import { formatMoney } from '@/features/itinerary/item-format';
import { Text, useTheme, withOpacity } from '@/ui';

import type { TotalBudgetLine } from '../category-model';
import { formatPercent } from '../category-shares';
import { orderedTotals, spokenMoney } from '../expense-model';
import type { Expense } from '../types';

export type TotalsHeaderProps = {
  expenses: readonly Expense[];
  /** `Toplam harcama` or `Toplam · Yeme & içme` while filtered. */
  label: string;
  /** Per-currency budget progress; a currency without a budget shows no bar. */
  budgets?: readonly TotalBudgetLine[];
};

/** One card per currency, never one combined number (ADR 0023). */
export function TotalsHeader({ expenses, label, budgets = [] }: TotalsHeaderProps) {
  const theme = useTheme();
  const totals = orderedTotals(expenses);
  if (totals.length === 0) return null;
  return (
    <View style={{ paddingHorizontal: theme.space.lg, paddingTop: theme.space.sm, gap: 12 }}>
      {totals.map((total) => {
        const budget = budgets.find((line) => line.currency === total.currency);
        const ratio =
          budget !== undefined && budget.budgetMinor > 0
            ? budget.spentMinor / budget.budgetMinor
            : null;
        const over = budget !== undefined && budget.spentMinor > budget.budgetMinor;
        // Green while within budget, red once it is exceeded.
        const tone = over ? theme.color.danger : theme.color.success;
        const left = budget === undefined ? 0 : budget.budgetMinor - budget.spentMinor;
        return (
          <View
            key={total.currency}
            style={[
              styles.card,
              {
                padding: theme.space.lg,
                gap: theme.space.md,
                borderRadius: 24,
                borderColor: withOpacity(BRAND_ORANGE, 0.3),
                backgroundColor: withOpacity(BRAND_ORANGE, 0.06),
              },
            ]}
          >
            <View
              accessible
              accessibilityLabel={`${total.currency} toplamı ${spokenMoney(total.minor, total.currency)}, ${total.count} harcama`}
              style={styles.top}
            >
              <View style={styles.flex}>
                <Text variant="bodyMedium" tone="textMuted" accessibilityRole="header">
                  {label}
                </Text>
                <Text
                  variant="displayMedium"
                  style={{ fontVariant: ['tabular-nums'], fontWeight: '800', fontSize: 34 }}
                >
                  {formatMoney(total.minor, total.currency)}
                </Text>
              </View>
              {budget !== undefined && ratio !== null ? (
                <View
                  style={[
                    styles.pill,
                    {
                      borderRadius: theme.radius.full,
                      backgroundColor: withOpacity(tone, 0.12),
                    },
                  ]}
                >
                  <Text variant="labelMedium" style={{ color: tone }}>
                    {over
                      ? `${formatMoney(-left, total.currency)} aşıldı`
                      : `${formatMoney(left, total.currency)} kaldı`}
                  </Text>
                </View>
              ) : null}
            </View>
            <Text variant="bodySmall" tone="textMuted">
              {total.currency} · {total.count} harcama
            </Text>

            {budget !== undefined && ratio !== null ? (
              <View style={{ gap: theme.space.xs }}>
                <View style={styles.between}>
                  <Text variant="labelMedium">Kullanılan bütçe</Text>
                  <Text variant="labelMedium" style={{ color: tone }}>
                    {formatPercent(Math.round(ratio * 1000) / 10)}
                  </Text>
                </View>
                <View
                  accessibilityRole="progressbar"
                  accessibilityLabel={`${spokenMoney(budget.budgetMinor, total.currency)} bütçenin ${spokenMoney(budget.spentMinor, total.currency)} harcandı`}
                  accessibilityValue={{
                    min: 0,
                    max: budget.budgetMinor,
                    now: Math.min(budget.spentMinor, budget.budgetMinor),
                  }}
                  style={[
                    styles.track,
                    { backgroundColor: withOpacity(tone, 0.15), borderRadius: 5 },
                  ]}
                >
                  <View
                    style={{
                      width: `${Math.round(Math.min(ratio, 1) * 100)}%`,
                      height: 10,
                      borderRadius: 5,
                      backgroundColor: tone,
                    }}
                  />
                </View>
                <Text variant="bodySmall" tone="textMuted">
                  {formatMoney(budget.spentMinor, total.currency)} /{' '}
                  {formatMoney(budget.budgetMinor, total.currency)} · bütçeli kategoriler
                </Text>
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1 },
  top: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  flex: { flex: 1 },
  pill: { paddingHorizontal: 12, paddingVertical: 6 },
  between: { flexDirection: 'row', justifyContent: 'space-between' },
  track: { height: 10, overflow: 'hidden' },
});
