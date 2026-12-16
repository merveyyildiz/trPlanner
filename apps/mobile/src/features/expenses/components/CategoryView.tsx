import { StyleSheet, View } from 'react-native';
import { AlertTriangle, ChevronRight, Info } from 'lucide-react-native';

import { formatMoney } from '@/features/itinerary/item-format';
import { PressableScale, Text, useTheme } from '@/ui';
import type { ExpenseCategory } from '@trplanner/shared';

import { buildCategoryView, type BudgetLine } from '../category-model';
import { formatTotalsLine, spokenAmountList, spokenCategory, spokenMoney } from '../expense-model';
import { expenseCategoryLabel } from '../types';
import type { ExpenseSummary } from '../use-expenses';
import { CategoryIcon } from './CategoryIcon';

export type CategoryViewProps = {
  summary: ExpenseSummary;
  onFilterCategory: (category: ExpenseCategory) => void;
  onAddBudget: (category: ExpenseCategory) => void;
  onEditBudgets: () => void;
};

export function CategoryView({
  summary,
  onFilterCategory,
  onAddBudget,
  onEditBudgets,
}: CategoryViewProps) {
  const theme = useTheme();
  const view = buildCategoryView(summary);
  const hasBudgets = summary.budgets.effective.length > 0;

  return (
    <View>
      {view.totalBudgets.map((line) => (
        <View
          key={line.currency}
          accessible
          accessibilityLabel={`Toplam bütçe ${line.currency}, ${spokenMoney(line.budgetMinor, line.currency)} bütçenin ${spokenMoney(line.spentMinor, line.currency)} harcandı`}
          style={[styles.total, { padding: theme.space.lg, borderBottomColor: theme.color.border }]}
        >
          <Text variant="titleMedium">Toplam bütçe · {line.currency}</Text>
          <Text variant="bodyMedium" style={{ fontVariant: ['tabular-nums'] }}>
            {formatMoney(line.spentMinor, line.currency)} /{' '}
            {formatMoney(line.budgetMinor, line.currency)}
          </Text>
          <Text variant="bodySmall" tone="textMuted">
            Bütçeli kategorilerdeki {line.currency} harcaması
          </Text>
        </View>
      ))}

      {hasBudgets ? (
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="Bütçeleri düzenle"
          onPress={onEditBudgets}
          style={[styles.editBudgets, { minHeight: theme.minTouchTarget, padding: theme.space.lg }]}
        >
          <Text variant="labelLarge" tone="accent">
            Bütçeleri düzenle
          </Text>
        </PressableScale>
      ) : null}

      {view.rows.map((row) => {
        const label = expenseCategoryLabel(row.category);
        return (
          <View
            key={row.category}
            style={[
              styles.block,
              {
                padding: theme.space.lg,
                gap: theme.space.sm,
                borderBottomColor: theme.color.border,
              },
            ]}
          >
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={
                row.hasSpending
                  ? `${spokenCategory(label)}, ${spokenAmountList(row.spent)}. Harcamaları gör`
                  : spokenCategory(label)
              }
              disabled={!row.hasSpending}
              onPress={() => onFilterCategory(row.category)}
              style={[styles.header, { minHeight: theme.minTouchTarget, gap: theme.space.md }]}
            >
              <CategoryIcon category={row.category} size={32} />
              <Text variant="titleMedium" style={styles.flex}>
                {label}
              </Text>
              {row.hasSpending ? (
                <>
                  <Text variant="labelMedium" tone="textMuted">
                    Harcamaları gör
                  </Text>
                  <ChevronRight size={16} color={theme.color.textMuted} />
                </>
              ) : null}
            </PressableScale>

            {row.budgets.map((line) => (
              <BudgetBar key={line.budget.id} line={line} onEditBudgets={onEditBudgets} />
            ))}

            {row.budgets.length > 0 && row.outsideBudget.length > 0 ? (
              <View
                accessible
                accessibilityLabel={`Bu bütçeye dahil olmayan harcama: ${spokenAmountList(row.outsideBudget)}`}
                style={[styles.inline, { gap: theme.space.xs }]}
              >
                <Info size={16} color={theme.color.textMuted} />
                <Text variant="bodySmall" tone="textMuted" style={styles.flex}>
                  Bütçeye dahil değil · {formatTotalsLine(row.outsideBudget)}
                </Text>
              </View>
            ) : null}

            {row.budgets.length === 0 ? (
              <View style={{ gap: theme.space.xs }}>
                <Text variant="bodyMedium" style={{ fontVariant: ['tabular-nums'] }}>
                  {formatTotalsLine(row.spent)}
                </Text>
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel={`${spokenCategory(label)} için bütçe ekle`}
                  onPress={() => onAddBudget(row.category)}
                  style={[styles.addBudget, { minHeight: theme.minTouchTarget }]}
                >
                  <Text variant="labelLarge" tone="accent">
                    Bütçe ekle
                  </Text>
                </PressableScale>
              </View>
            ) : null}
          </View>
        );
      })}

      {view.omitted > 0 && view.rows.length > 0 ? (
        <Text variant="bodySmall" tone="textMuted" style={{ padding: theme.space.lg }}>
          Harcaması ve bütçesi olmayan kategoriler gösterilmiyor.
        </Text>
      ) : null}
    </View>
  );
}

function BudgetBar({ line, onEditBudgets }: { line: BudgetLine; onEditBudgets: () => void }) {
  const theme = useTheme();
  const { budget, spentMinor, remainingMinor, over } = line;
  const ratio = budget.amount_minor > 0 ? Math.min(spentMinor / budget.amount_minor, 1) : 1;
  const exactly = !over && remainingMinor === 0;
  const status = over
    ? `${formatMoney(-remainingMinor, budget.currency)} aşıldı`
    : exactly
      ? 'Bütçe doldu'
      : `Kalan ${formatMoney(remainingMinor, budget.currency)}`;
  const spokenStatus = over
    ? `${spokenMoney(budget.amount_minor, budget.currency)} bütçe ${spokenMoney(-remainingMinor, budget.currency)} aşıldı`
    : `${spokenMoney(budget.amount_minor, budget.currency)} bütçenin ${spokenMoney(spentMinor, budget.currency)} harcandı, ${spokenMoney(remainingMinor, budget.currency)} kaldı`;

  return (
    <View style={{ gap: theme.space.xs }}>
      <View
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
        style={styles.amounts}
      >
        <Text variant="bodyMedium" style={{ fontVariant: ['tabular-nums'] }}>
          {formatMoney(spentMinor, budget.currency)} /{' '}
          {formatMoney(budget.amount_minor, budget.currency)}
        </Text>
        <View style={[styles.inline, { gap: theme.space.xs }]}>
          {over ? <AlertTriangle size={14} color={theme.color.danger} /> : null}
          <Text variant="bodySmall" tone="textMuted">
            {status}
          </Text>
        </View>
      </View>
      <View
        accessibilityRole="progressbar"
        accessibilityLabel={spokenStatus}
        accessibilityValue={{
          min: 0,
          max: budget.amount_minor,
          now: Math.min(spentMinor, budget.amount_minor),
          text: spokenStatus,
        }}
        style={[
          styles.track,
          { backgroundColor: theme.color.border, borderRadius: theme.radius.full },
        ]}
      >
        <View
          style={{
            width: `${Math.round(ratio * 100)}%`,
            height: 8,
            borderRadius: theme.radius.full,
            backgroundColor: over ? theme.color.danger : theme.color.success,
          }}
        />
      </View>
      {line.duplicate ? (
        <View style={[styles.inline, { gap: theme.space.xs }]}>
          <AlertTriangle size={14} color={theme.color.warning} />
          <Text variant="bodySmall" style={styles.flex}>
            Bu kategori için iki {budget.currency} bütçesi var. Birini sil.
          </Text>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Bütçeleri düzenle"
            onPress={onEditBudgets}
            style={{ minHeight: theme.minTouchTarget, justifyContent: 'center' }}
          >
            <Text variant="labelLarge" tone="accent">
              Bütçeleri düzenle
            </Text>
          </PressableScale>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  total: { borderBottomWidth: StyleSheet.hairlineWidth, gap: 2 },
  editBudgets: { alignItems: 'flex-end', justifyContent: 'center' },
  block: { borderBottomWidth: StyleSheet.hairlineWidth },
  header: { flexDirection: 'row', alignItems: 'center' },
  amounts: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  inline: { flexDirection: 'row', alignItems: 'center' },
  track: { height: 8, overflow: 'hidden' },
  addBudget: { alignSelf: 'flex-start', justifyContent: 'center' },
});
