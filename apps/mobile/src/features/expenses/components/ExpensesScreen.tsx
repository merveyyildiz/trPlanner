import { useMemo, useState } from 'react';
import { RefreshControl, ScrollView, SectionList, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Plus, Wallet, X } from 'lucide-react-native';
import type { ExpenseCategory } from '@trplanner/shared';

import { useDb } from '@/features/data/DatabaseProvider';
import { BRAND_ORANGE } from '@/features/itinerary/brand';
import { groupConflicts, type ConflictGroup } from '@/features/sync/conflict-labels';
import { ConflictDetailSheet } from '@/features/sync/ConflictDetailSheet';
import { SyncIndicator } from '@/features/sync/SyncIndicator';
import { useSync } from '@/features/sync/SyncProvider';
import { useTripDetail } from '@/features/trips/use-trips';
import {
  Dialog,
  EmptyState,
  ErrorState,
  PageHeader,
  PressableScale,
  Skeleton,
  Text,
  useTheme,
  useToast,
  withOpacity,
} from '@/ui';

import {
  expenseDateLabel,
  formatAmountList,
  formatTotalsLine,
  groupExpenses,
  spokenAmountList,
  type ExpenseGroup,
} from '../expense-model';
import { buildCategoryView } from '../category-model';
import { orderedTotals } from '../expense-model';
import { useLinkOptions, type LinkOption } from '../link-options';
import { buildPlannedCosts } from '../planned-costs';
import { deleteExpense } from '../operations';
import { expenseCategoryLabel, expenseTargetKey, expenseTargetOf, type Expense } from '../types';
import { useConflictedExpenseIds, useExpenseSummary, usePendingExpenseIds } from '../use-expenses';
import { BudgetFormModal, type BudgetFormMode } from './BudgetFormModal';
import { BudgetsModal } from './BudgetsModal';
import { CategoryView } from './CategoryView';
import { ExpenseFormModal } from './ExpenseFormModal';
import { CategoryStrip } from './CategoryStrip';
import { ExpenseRow } from './ExpenseRow';
import { PlannedCosts } from './PlannedCosts';
import { TotalsHeader } from './TotalsHeader';

export type ExpensesFilter =
  { kind: 'category'; category: ExpenseCategory } | { kind: 'link'; key: string; label: string };

export type ExpensesScreenProps = {
  tripId: string;
  /** From the detail sheets' `Tümünü gör`: `item:<id>` / `stay:<id>`. */
  initialLinkKey?: string;
  initialCategory?: ExpenseCategory;
};

type ViewMode = 'days' | 'categories';

/** The trip's Harcamalar tab (UX spec S2, S3): per-currency totals, days list, category budgets. */
export function ExpensesScreen({ tripId, initialLinkKey, initialCategory }: ExpensesScreenProps) {
  const theme = useTheme();
  const router = useRouter();
  const db = useDb();
  const toast = useToast();
  const { triggerSync, conflicts } = useSync();
  const { trip, days } = useTripDetail(tripId);
  const { summary, loading, error, refresh } = useExpenseSummary(tripId);
  const { options } = useLinkOptions(tripId, days);
  const pending = usePendingExpenseIds();
  const conflicted = useConflictedExpenseIds();

  const [view, setView] = useState<ViewMode>('days');
  const [filter, setFilter] = useState<ExpensesFilter | null>(() =>
    initialLinkKey !== undefined
      ? { kind: 'link', key: initialLinkKey, label: '' }
      : initialCategory !== undefined
        ? { kind: 'category', category: initialCategory }
        : null,
  );
  const [adding, setAdding] = useState(false);
  const [addingFor, setAddingFor] = useState<LinkOption | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [budgetsOpen, setBudgetsOpen] = useState(false);
  const [budgetForm, setBudgetForm] = useState<BudgetFormMode | null>(null);
  const [conflictGroup, setConflictGroup] = useState<ConflictGroup | null>(null);
  const [deleting, setDeleting] = useState<Expense | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const linkTitles = useMemo(() => new Map(options.map((o) => [o.key, o.title])), [options]);
  const dayRefs = useMemo(
    () =>
      [...days]
        .sort((a, b) => (a.date < b.date ? -1 : 1))
        .map((day, index) => ({ date: day.date, index: index + 1 })),
    [days],
  );

  // Planned costs (item / stay "Ücret") are read from the same records as the link options, so a
  // price typed on a hotel shows here without a second copy of the data.
  const planned = useMemo(() => {
    const linked = new Set<string>();
    for (const expense of summary?.expenses ?? []) {
      const target = expenseTargetOf(expense);
      if (target !== null) linked.add(expenseTargetKey(target));
    }
    return buildPlannedCosts(options, linked);
  }, [options, summary]);

  const filtered = useMemo(() => {
    if (summary === null) return [];
    if (filter === null) return summary.expenses;
    if (filter.kind === 'category') {
      return summary.expenses.filter((e) => e.category === filter.category);
    }
    return summary.expenses.filter((e) => expenseTargetKey(expenseTargetOf(e)) === filter.key);
  }, [summary, filter]);
  const groups = useMemo(() => groupExpenses(filtered, dayRefs), [filtered, dayRefs]);

  const budgetLines = useMemo(
    () => (summary === null ? [] : buildCategoryView(summary).totalBudgets),
    [summary],
  );
  const primaryCurrency = useMemo(() => orderedTotals(filtered)[0]?.currency ?? null, [filtered]);

  const goBack = (): void => router.push('/trips');
  const filterLabel =
    filter === null
      ? null
      : filter.kind === 'category'
        ? expenseCategoryLabel(filter.category)
        : (linkTitles.get(filter.key) ?? 'Kayıt');

  if (loading && summary === null) {
    return (
      <View style={[styles.root, { backgroundColor: theme.color.surfaceRaised }]}>
        <PageHeader title={trip?.name ?? '...'} subtitle="Harcamalar" onBack={goBack} />
        <View testID="expenses-loading" style={{ padding: theme.space.lg, gap: theme.space.lg }}>
          <Skeleton shape="rect" height={56} />
          <Skeleton shape="rect" height={44} />
          <Skeleton shape="text" lines={3} />
        </View>
      </View>
    );
  }
  if (error !== null || summary === null) {
    return (
      <View style={[styles.root, { backgroundColor: theme.color.surfaceRaised }]}>
        <PageHeader title={trip?.name ?? 'Seyahat'} subtitle="Harcamalar" onBack={goBack} />
        <ErrorState
          title="Okunamadı"
          message="Harcamalar cihazdan okunamadı."
          retryLabel="Tekrar dene"
          onRetry={refresh}
        />
      </View>
    );
  }

  const firstUse =
    summary.expenses.length === 0 &&
    summary.budgets.effective.length === 0 &&
    planned.rows.length === 0;
  const noExpenses = summary.expenses.length === 0;

  const onRefresh = (): void => {
    setRefreshing(true);
    triggerSync();
    refresh();
    setTimeout(() => setRefreshing(false), 800);
  };

  const switcher = (
    <View
      style={{
        paddingHorizontal: theme.space.lg,
        paddingTop: theme.space.lg,
        paddingBottom: theme.space.sm,
        gap: theme.space.sm,
      }}
    >
      <View
        accessibilityRole="tablist"
        style={[
          styles.switcher,
          {
            borderColor: theme.color.border,
            borderRadius: theme.radius.full,
            backgroundColor: withOpacity(BRAND_ORANGE, 0.08),
          },
        ]}
      >
        {(['days', 'categories'] as const).map((mode) => {
          const selected = view === mode;
          const label = mode === 'days' ? 'Günler' : 'Kategoriler';
          return (
            <PressableScale
              key={mode}
              accessibilityRole="tab"
              accessibilityLabel={label}
              accessibilityState={{ selected }}
              onPress={() => setView(mode)}
              style={[
                styles.segment,
                {
                  minHeight: theme.minTouchTarget,
                  borderRadius: theme.radius.full,
                  backgroundColor: selected ? BRAND_ORANGE : 'transparent',
                },
              ]}
            >
              <Text
                variant="labelLarge"
                style={{ color: selected ? theme.color.accentText : theme.color.textMuted }}
              >
                {label}
              </Text>
            </PressableScale>
          );
        })}
      </View>
      {filter !== null && filterLabel !== null ? (
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={`Filtre: ${filterLabel.replace('&', 've')}. Kaldırmak için dokun`}
          onPress={() => setFilter(null)}
          style={[
            styles.filterChip,
            {
              minHeight: theme.minTouchTarget,
              gap: theme.space.xs,
              borderColor: theme.color.accent,
              borderRadius: theme.radius.full,
              paddingHorizontal: theme.space.md,
            },
          ]}
        >
          <Text variant="labelLarge" tone="accent">
            {filterLabel}
          </Text>
          <X size={16} color={theme.color.accent} />
        </PressableScale>
      ) : null}
    </View>
  );

  const header = (
    <View>
      <View style={{ paddingHorizontal: theme.space.lg }}>
        <SyncIndicator />
      </View>
      {noExpenses ? null : (
        <TotalsHeader
          expenses={filtered}
          label={filterLabel === null ? 'Toplam harcama' : `Toplam · ${filterLabel}`}
          budgets={filter === null ? budgetLines : []}
        />
      )}
      {noExpenses || filter !== null || primaryCurrency === null || view !== 'days' ? null : (
        <CategoryStrip
          expenses={filtered}
          currency={primaryCurrency}
          onDetails={() => setView('categories')}
          onSelectCategory={(category) => setFilter({ kind: 'category', category })}
        />
      )}
      {switcher}
      {noExpenses || view !== 'days' ? null : (
        <View style={[styles.recent, { paddingHorizontal: theme.space.lg }]}>
          <Text variant="titleLarge" accessibilityRole="header">
            Harcamalar
          </Text>
          <Text variant="bodyMedium" tone="textMuted">
            {filtered.length} işlem
          </Text>
        </View>
      )}
    </View>
  );

  // A conflicted expense opens the resolution sheet its row line promises; the plain editor would
  // queue a new edit behind the parked one.
  const openExpense = (expense: Expense): void => {
    const group = conflicted.has(expense.id)
      ? groupConflicts(conflicts).find((g) => g.entity === 'expenses' && g.entityId === expense.id)
      : undefined;
    if (group !== undefined) setConflictGroup(group);
    else setEditingId(expense.id);
  };

  const renderRow = (expense: Expense, group: ExpenseGroup, index = 0) => {
    const target = expenseTargetOf(expense);
    const last = index === group.data.length - 1;
    const position = index === 0 ? (last ? 'only' : 'first') : last ? 'last' : 'middle';
    return (
      <ExpenseRow
        expense={expense}
        linkTitle={target === null ? null : (linkTitles.get(expenseTargetKey(target)) ?? null)}
        showDate={group.kind !== 'day'}
        pending={expense.version === 0 || pending.has(expense.id)}
        conflicted={conflicted.has(expense.id)}
        onPress={openExpense}
        onDelete={setDeleting}
        position={position}
      />
    );
  };

  const confirmDelete = async (): Promise<void> => {
    if (deleting === null) return;
    const target = deleting;
    setDeleting(null);
    try {
      await deleteExpense(db, target.id);
      toast.show({ message: 'Harcama silindi' });
    } catch {
      toast.show({ message: 'Silinemedi. Tekrar dene.' });
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: theme.color.surfaceRaised }]}>
      <PageHeader title={trip?.name ?? 'Seyahat'} subtitle="Harcamalar" onBack={goBack} />

      {firstUse ? (
        <EmptyState
          icon={Wallet}
          title="Henüz harcama yok"
          description="Ödediklerini buraya ekle. Her para birimi ayrı toplanır, çevrilmez."
          action={{ label: 'Harcama ekle', onPress: () => setAdding(true) }}
        />
      ) : view === 'days' ? (
        <SectionList
          sections={groups}
          keyExtractor={(expense) => expense.id}
          renderItem={({ item, section, index }) => renderRow(item, section, index)}
          renderSectionHeader={({ section }) => <GroupHeader group={section} />}
          stickySectionHeadersEnabled
          ListHeaderComponent={header}
          ListEmptyComponent={
            <View style={{ padding: theme.space.lg, gap: theme.space.sm }}>
              <Text variant="bodyMedium" tone="textMuted">
                {noExpenses
                  ? 'Henüz harcama yok.'
                  : filter?.kind === 'category'
                    ? 'Bu kategoride harcama yok.'
                    : 'Bu kayda bağlı harcama kalmadı.'}
              </Text>
              {filter !== null ? (
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel="Filtreyi kaldır"
                  onPress={() => setFilter(null)}
                  style={{ minHeight: theme.minTouchTarget, justifyContent: 'center' }}
                >
                  <Text variant="labelLarge" tone="accent">
                    Filtreyi kaldır
                  </Text>
                </PressableScale>
              ) : null}
            </View>
          }
          ListFooterComponent={
            filter === null ? (
              <PlannedCosts planned={planned} onAddExpense={setAddingFor} />
            ) : undefined
          }
          contentContainerStyle={{ paddingBottom: 96 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        />
      ) : (
        <ScrollView
          contentContainerStyle={{ paddingBottom: 96 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        >
          {header}
          <CategoryView
            summary={summary}
            onFilterCategory={(category) => {
              setFilter({ kind: 'category', category });
              setView('days');
            }}
            onAddBudget={(category) => setBudgetForm({ kind: 'create', tripId, category })}
            onEditBudgets={() => setBudgetsOpen(true)}
          />
          <PlannedCosts planned={planned} onAddExpense={setAddingFor} />
        </ScrollView>
      )}

      {firstUse ? null : (
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="Harcama ekle"
          onPress={() => setAdding(true)}
          style={[
            styles.fab,
            {
              backgroundColor: BRAND_ORANGE,
              borderRadius: theme.radius.full,
              gap: theme.space.sm,
              right: theme.space.lg,
              bottom: theme.space.lg,
            },
          ]}
        >
          <Plus size={20} color={theme.color.accentText} />
          <Text variant="labelLarge" tone="accentText">
            Harcama ekle
          </Text>
        </PressableScale>
      )}
      {firstUse ? (
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="Bütçe belirle"
          onPress={() => setBudgetForm({ kind: 'create', tripId, category: 'other' })}
          style={{
            minHeight: theme.minTouchTarget,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text variant="labelLarge" tone="accent">
            Bütçe belirle
          </Text>
        </PressableScale>
      ) : null}

      {adding ? (
        <ExpenseFormModal mode={{ kind: 'create', tripId }} onClose={() => setAdding(false)} />
      ) : null}
      {addingFor !== null ? (
        <ExpenseFormModal
          mode={{ kind: 'create', tripId, link: addingFor.target }}
          contextLabel={`${addingFor.title} için`}
          onClose={() => setAddingFor(null)}
        />
      ) : null}
      {editingId !== null ? (
        <ExpenseFormModal
          mode={{ kind: 'edit', expenseId: editingId }}
          onClose={() => setEditingId(null)}
        />
      ) : null}
      <BudgetsModal visible={budgetsOpen} tripId={tripId} onDismiss={() => setBudgetsOpen(false)} />
      {budgetForm !== null ? (
        <BudgetFormModal
          mode={budgetForm}
          onClose={() => setBudgetForm(null)}
          onEditExisting={(budgetId) => setBudgetForm({ kind: 'edit', budgetId })}
        />
      ) : null}
      <ConflictDetailSheet
        visible={conflictGroup !== null}
        group={conflictGroup}
        onDismiss={() => setConflictGroup(null)}
        onResolved={() => setConflictGroup(null)}
      />

      <Dialog
        visible={deleting !== null}
        title="Harcama silinsin mi?"
        message={
          deleting === null
            ? undefined
            : `${expenseCategoryLabel(deleting.category)} · ${formatAmountList([{ currency: deleting.currency, minor: deleting.amount_minor }])}${deleting.spent_on === null ? '' : ` · ${expenseDateLabel(deleting.spent_on, false)}`}. Bu cihazdan ve eşitlenince diğer cihazlardan kaldırılır.`
        }
        onRequestClose={() => setDeleting(null)}
        actions={[
          { label: 'Sil', tone: 'danger', onPress: () => void confirmDelete() },
          { label: 'Vazgeç', onPress: () => setDeleting(null) },
        ]}
      />
    </View>
  );
}

function GroupHeader({ group }: { group: ExpenseGroup }) {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="header"
      accessibilityLabel={`${group.title}, toplam ${spokenAmountList(group.totals)}`}
      style={[
        styles.groupHeader,
        {
          minHeight: theme.minTouchTarget,
          paddingHorizontal: theme.space.lg,
          paddingVertical: theme.space.sm,
          gap: theme.space.sm,
          backgroundColor: theme.color.surfaceRaised,
          borderBottomColor: theme.color.border,
          borderBottomWidth: 0,
        },
      ]}
    >
      <Text
        variant="titleMedium"
        style={styles.flex}
        importantForAccessibility="no-hide-descendants"
      >
        {group.title}
      </Text>
      <View
        style={[
          styles.totalPill,
          { borderRadius: theme.radius.full, backgroundColor: withOpacity(BRAND_ORANGE, 0.12) },
        ]}
      >
        <Text
          variant="labelLarge"
          style={[styles.groupTotals, { fontVariant: ['tabular-nums'] }]}
          importantForAccessibility="no-hide-descendants"
        >
          {formatTotalsLine(group.totals)}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  recent: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  switcher: { flexDirection: 'row', borderWidth: 1, padding: 2 },
  segment: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderWidth: 1,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  totalPill: { paddingHorizontal: 12, paddingVertical: 4, flexShrink: 1 },
  groupTotals: { textAlign: 'right', flexShrink: 1 },
  fab: {
    position: 'absolute',
    minHeight: 56,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
  },
});
