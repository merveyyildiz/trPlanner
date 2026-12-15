import { StyleSheet, View } from 'react-native';

import { formatMoney } from '@/features/itinerary/item-format';
import { PressableScale, Text, useTheme } from '@/ui';

import { formatTotalsLine, spokenMoney } from '../expense-model';
import type { LinkOption } from '../link-options';
import type { PlannedCosts as PlannedCostsData } from '../planned-costs';
import { CategoryIcon } from './CategoryIcon';

export type PlannedCostsProps = {
  planned: PlannedCostsData;
  onAddExpense: (option: LinkOption) => void;
};

/**
 * Prices typed on items and stays (`Ücret`), shown beside the expenses. They are plans: never part
 * of the totals above, so a hotel price is visible here without being counted as money spent.
 */
export function PlannedCosts({ planned, onAddExpense }: PlannedCostsProps) {
  const theme = useTheme();
  if (planned.rows.length === 0) return null;
  return (
    <View testID="planned-costs">
      <View
        accessibilityRole="header"
        style={[
          styles.header,
          {
            minHeight: theme.minTouchTarget,
            paddingHorizontal: theme.space.lg,
            paddingTop: theme.space.lg,
            gap: theme.space.xs,
          },
        ]}
      >
        <Text variant="titleMedium">Planlanan ücretler</Text>
        <Text variant="bodySmall" tone="textMuted">
          Kayıtlara yazdığın fiyatlar. Harcama toplamına katılmaz; ödediğinde “Harcama olarak ekle”
          ile gerçek tutarı gir.
        </Text>
        {planned.totals.length > 0 ? (
          <Text variant="labelLarge" style={{ fontVariant: ['tabular-nums'] }}>
            Henüz harcamaya dönmemiş: {formatTotalsLine(planned.totals)}
          </Text>
        ) : null}
      </View>
      {planned.rows.map((row) => {
        const amount = formatMoney(row.costMinor, row.costCurrency);
        return (
          <View
            key={row.key}
            style={[
              styles.row,
              {
                paddingHorizontal: theme.space.lg,
                paddingVertical: theme.space.sm,
                gap: theme.space.md,
                borderBottomColor: theme.color.border,
              },
            ]}
          >
            <CategoryIcon category={row.option.category ?? 'other'} />
            <View
              style={styles.flex}
              accessible
              accessibilityLabel={`${row.option.title}, ${row.option.section}, planlanan ${spokenMoney(row.costMinor, row.costCurrency)}${row.hasExpense ? ', harcama eklendi' : ''}`}
            >
              <Text variant="titleMedium" numberOfLines={1}>
                {row.option.title}
              </Text>
              <Text variant="bodySmall" tone="textMuted" numberOfLines={1}>
                {row.option.section}
              </Text>
              <Text variant="labelLarge" style={{ fontVariant: ['tabular-nums'] }}>
                {amount}
              </Text>
            </View>
            {row.hasExpense ? (
              <Text variant="bodySmall" tone="textMuted">
                Harcama eklendi
              </Text>
            ) : (
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel={`${row.option.title} için harcama olarak ekle`}
                onPress={() => onAddExpense(row.option)}
                style={[
                  styles.action,
                  {
                    minHeight: theme.minTouchTarget,
                    paddingHorizontal: theme.space.md,
                    borderColor: theme.color.accent,
                    borderRadius: theme.radius.full,
                  },
                ]}
              >
                <Text variant="labelLarge" tone="accent">
                  Harcama olarak ekle
                </Text>
              </PressableScale>
            )}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  flex: { flex: 1 },
  action: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, flexShrink: 0 },
});
