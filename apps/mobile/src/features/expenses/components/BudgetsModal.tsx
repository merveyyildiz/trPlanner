import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';

import { formatMoney } from '@/features/itinerary/item-format';
import { Button, PressableScale, Text, useTheme } from '@/ui';

import { spokenCategory, spokenMoney } from '../expense-model';
import { expenseCategoryLabel, type ExpenseBudget } from '../types';
import { useBudgets, usePendingBudgetIds } from '../use-expenses';
import { BudgetFormModal, type BudgetFormMode } from './BudgetFormModal';
import { CategoryIcon } from './CategoryIcon';
import { PickerModal } from './PickerModal';

export type BudgetsModalProps = {
  visible: boolean;
  tripId: string;
  onDismiss: () => void;
};

/** All budgets of the trip, duplicates included (UX spec S5.1); the editor opens on top. */
export function BudgetsModal({ visible, tripId, onDismiss }: BudgetsModalProps) {
  const theme = useTheme();
  const { budgets, duplicates, loading } = useBudgets(tripId);
  const pending = usePendingBudgetIds();
  const [form, setForm] = useState<BudgetFormMode | null>(null);
  const keptIds = new Set(duplicates.map((d) => d.keptId));
  const extraIds = new Set(duplicates.flatMap((d) => d.extraIds));

  const sorted = [...budgets].sort(
    (a, b) =>
      a.category.localeCompare(b.category) ||
      a.currency.localeCompare(b.currency) ||
      (a.id < b.id ? -1 : 1),
  );

  return (
    <PickerModal visible={visible} title="Bütçeler" onDismiss={onDismiss}>
      <Text variant="bodySmall" tone="textMuted">
        Her bütçe bir kategori ve bir para birimi içindir. Sadece aynı para birimindeki harcamalarla
        karşılaştırılır; çeviri yapılmaz.
      </Text>
      <ScrollView style={styles.flex}>
        {!loading && sorted.length === 0 ? (
          <Text variant="bodyMedium" tone="textMuted" style={{ paddingVertical: theme.space.md }}>
            Henüz bütçe yok. Bir kategori için harcama sınırı koyabilirsin.
          </Text>
        ) : null}
        {sorted.map((budget) => (
          <BudgetRow
            key={budget.id}
            budget={budget}
            pill={
              extraIds.has(budget.id) ? 'Kullanılmıyor' : keptIds.has(budget.id) ? 'Geçerli' : null
            }
            pending={budget.version === 0 || pending.has(budget.id)}
            onPress={() => setForm({ kind: 'edit', budgetId: budget.id })}
          />
        ))}
        {duplicates.map((d) => (
          <Text
            key={`${d.category}|${d.currency}`}
            variant="bodySmall"
            style={{ paddingVertical: theme.space.sm }}
          >
            {`${expenseCategoryLabel(d.category)}: Bu kategori için iki ${d.currency} bütçesi var. Birini sil.`}
          </Text>
        ))}
        <View style={{ paddingVertical: theme.space.lg }}>
          <Button
            label="Bütçe ekle"
            variant="secondary"
            onPress={() => setForm({ kind: 'create', tripId })}
          />
        </View>
      </ScrollView>
      {form !== null ? (
        <BudgetFormModal
          mode={form}
          onClose={() => setForm(null)}
          onEditExisting={(budgetId) => setForm({ kind: 'edit', budgetId })}
        />
      ) : null}
    </PickerModal>
  );
}

function BudgetRow({
  budget,
  pill,
  pending,
  onPress,
}: {
  budget: ExpenseBudget;
  pill: string | null;
  pending: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const label = expenseCategoryLabel(budget.category);
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`${spokenCategory(label)}, ${spokenMoney(budget.amount_minor, budget.currency)}${pill === null ? '' : `, ${pill}`}${pending ? '. Henüz eşitlenmedi' : ''}`}
      onPress={onPress}
      style={[
        styles.row,
        { minHeight: 56, gap: theme.space.md, borderBottomColor: theme.color.border },
      ]}
    >
      <CategoryIcon category={budget.category} size={32} />
      <View style={styles.flex} importantForAccessibility="no-hide-descendants">
        <Text variant="titleMedium">{label}</Text>
        {pending ? (
          <Text variant="bodySmall" tone="textMuted">
            Henüz eşitlenmedi
          </Text>
        ) : null}
      </View>
      {pill !== null ? (
        <View
          style={[
            styles.pill,
            { borderColor: theme.color.border, borderRadius: theme.radius.full },
          ]}
        >
          <Text variant="labelSmall">{pill}</Text>
        </View>
      ) : null}
      <Text variant="labelLarge" style={{ fontVariant: ['tabular-nums'] }}>
        {formatMoney(budget.amount_minor, budget.currency)}
      </Text>
      <ChevronRight size={16} color={theme.color.textMuted} />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  pill: { borderWidth: 1, paddingHorizontal: 8, paddingVertical: 2 },
});
