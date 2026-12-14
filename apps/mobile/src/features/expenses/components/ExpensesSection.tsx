import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Plus } from 'lucide-react-native';

import { PressableScale, Skeleton, Text, useTheme } from '@/ui';

import { formatTotalsLine, spokenAmountList } from '../expense-model';
import { expenseTargetKey, type ExpenseTarget } from '../types';
import {
  useConflictedExpenseIds,
  useExpensesForTarget,
  useLinkedExpenseSummary,
  usePendingExpenseIds,
} from '../use-expenses';
import { ExpenseFormModal, type ExpenseFormMode } from './ExpenseFormModal';
import { ExpenseRow } from './ExpenseRow';

export type ExpensesSectionProps = {
  tripId: string;
  target: ExpenseTarget;
  /** `Uçuş TK1035` / `Hotel Astoria`: the form's context line reads `<label> için`. */
  contextLabel: string;
  /** Called before navigating to the tab (the sheet closes itself). */
  onNavigate: () => void;
};

const PREVIEW_LIMIT = 3;

/** Expenses of one record inside its detail sheet (UX spec S6). */
export function ExpensesSection({
  tripId,
  target,
  contextLabel,
  onNavigate,
}: ExpensesSectionProps) {
  const theme = useTheme();
  const router = useRouter();
  const { expenses, loading, error, refresh } = useExpensesForTarget(target);
  const { summary } = useLinkedExpenseSummary(target);
  const pending = usePendingExpenseIds();
  const conflicted = useConflictedExpenseIds();
  const [form, setForm] = useState<ExpenseFormMode | null>(null);

  const preview = [...expenses]
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
    .slice(0, PREVIEW_LIMIT);

  return (
    <View style={{ gap: theme.space.sm }}>
      <View style={[styles.header, { gap: theme.space.sm }]}>
        <Text variant="titleMedium" accessibilityRole="header" style={styles.flex}>
          Harcamalar{expenses.length > 0 ? ` (${expenses.length})` : ''}
        </Text>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="Harcama ekle"
          onPress={() => setForm({ kind: 'create', tripId, link: target })}
          style={[
            styles.add,
            {
              minHeight: theme.minTouchTarget,
              minWidth: theme.minTouchTarget,
              gap: theme.space.xs,
            },
          ]}
        >
          <Plus size={16} color={theme.color.accent} />
          <Text variant="labelLarge" tone="accent">
            Harcama ekle
          </Text>
        </PressableScale>
      </View>

      {loading ? (
        <View testID="expenses-section-loading">
          <Skeleton shape="text" lines={1} />
        </View>
      ) : error !== null ? (
        <View style={{ gap: theme.space.sm }}>
          <Text variant="bodyMedium" tone="danger" accessibilityRole="alert">
            Harcamalar yüklenemedi.
          </Text>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Tekrar dene"
            onPress={refresh}
            style={{ minHeight: theme.minTouchTarget, justifyContent: 'center' }}
          >
            <Text variant="labelLarge" tone="accent">
              Tekrar dene
            </Text>
          </PressableScale>
        </View>
      ) : expenses.length === 0 ? (
        <Text variant="bodyMedium" tone="textMuted">
          Bu kayıt için harcama yok.
        </Text>
      ) : (
        <View>
          <Text
            variant="bodyMedium"
            style={{ fontVariant: ['tabular-nums'] }}
            accessibilityLabel={`Harcanan: ${spokenAmountList(summary.totals)}, ${summary.count} harcama`}
          >
            Harcanan: {formatTotalsLine(summary.totals)}
          </Text>
          {preview.map((expense) => (
            <ExpenseRow
              key={expense.id}
              expense={expense}
              linkTitle={null}
              hideLink
              pending={expense.version === 0 || pending.has(expense.id)}
              conflicted={conflicted.has(expense.id)}
              onPress={(row) => setForm({ kind: 'edit', expenseId: row.id })}
            />
          ))}
          {expenses.length > PREVIEW_LIMIT ? (
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={`Tümünü gör, ${expenses.length} harcama`}
              onPress={() => {
                onNavigate();
                router.push({
                  pathname: '/trips/[tripId]/expenses',
                  params: { tripId, link: expenseTargetKey(target) },
                });
              }}
              style={{ minHeight: theme.minTouchTarget, justifyContent: 'center' }}
            >
              <Text variant="labelLarge" tone="accent">
                Tümünü gör ({expenses.length})
              </Text>
            </PressableScale>
          ) : null}
        </View>
      )}

      {form !== null ? (
        <ExpenseFormModal
          mode={form}
          contextLabel={form.kind === 'create' ? `${contextLabel} için` : undefined}
          onClose={() => setForm(null)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center' },
  add: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
});
