import { StyleSheet, View } from 'react-native';

import { formatMoney } from '@/features/itinerary/item-format';
import { Text, useTheme } from '@/ui';

import { orderedTotals, spokenMoney } from '../expense-model';
import type { Expense } from '../types';

export type TotalsHeaderProps = {
  expenses: readonly Expense[];
  /** `Toplam harcama` or `Toplam · Yeme & içme` while filtered. */
  label: string;
};

/** One block per currency, never one combined number (ADR 0023). A wrapping row, no scroller. */
export function TotalsHeader({ expenses, label }: TotalsHeaderProps) {
  const theme = useTheme();
  const totals = orderedTotals(expenses);
  if (totals.length === 0) return null;
  return (
    <View style={{ padding: theme.space.lg, gap: theme.space.sm }}>
      <Text variant="labelMedium" tone="textMuted" accessibilityRole="header">
        {label}
      </Text>
      <View style={[styles.wrap, { gap: theme.space.lg }]}>
        {totals.map((total) => (
          <View
            key={total.currency}
            accessible
            accessibilityLabel={`${total.currency} toplamı ${spokenMoney(total.minor, total.currency)}, ${total.count} harcama`}
            style={styles.block}
          >
            <Text variant="displayMedium" style={{ fontVariant: ['tabular-nums'] }}>
              {formatMoney(total.minor, total.currency)}
            </Text>
            <Text variant="bodySmall" tone="textMuted">
              {total.currency} · {total.count} harcama
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  block: { minWidth: '40%', flexGrow: 1 },
});
