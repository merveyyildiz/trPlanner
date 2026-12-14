import { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { fromMinorUnits, type ExpenseCategory } from '@trplanner/shared';

import { useDb } from '@/features/data/DatabaseProvider';
import { CostFields } from '@/features/itinerary/components/CostFields';
import { FormModalShell } from '@/features/itinerary/components/FormModalShell';
import { formatMoney } from '@/features/itinerary/item-format';
import { Dialog, PressableScale, Text, useTheme, useToast } from '@/ui';

import { createBudget, deleteBudget, replaceBudget } from '../budgets';
import { ValidationError } from '../operations';
import { checkAmount, currencyChoices } from '../expense-form';
import { expenseCategoryLabel, type ExpenseBudget } from '../types';
import { useBudget, useBudgets, useExpenses } from '../use-expenses';
import { CategoryChips } from './CategoryChips';

export type BudgetFormMode =
  | { kind: 'create'; tripId: string; category?: ExpenseCategory }
  | { kind: 'edit'; budgetId: string };

export type BudgetFormModalProps = {
  mode: BudgetFormMode;
  onClose: () => void;
  /** `Onu düzenle` on the duplicate hint: switches the editor to the budget that already exists. */
  onEditExisting: (budgetId: string) => void;
};

export function BudgetFormModal({ mode, onClose, onEditExisting }: BudgetFormModalProps) {
  if (mode.kind === 'create') {
    return (
      <BudgetForm
        tripId={mode.tripId}
        budget={null}
        presetCategory={mode.category ?? null}
        onClose={onClose}
        onEditExisting={onEditExisting}
      />
    );
  }
  return <EditLoader budgetId={mode.budgetId} onClose={onClose} onEditExisting={onEditExisting} />;
}

function EditLoader({
  budgetId,
  onClose,
  onEditExisting,
}: {
  budgetId: string;
  onClose: () => void;
  onEditExisting: (budgetId: string) => void;
}) {
  const toast = useToast();
  const { budget, loading } = useBudget(budgetId);
  const [first, setFirst] = useState<ExpenseBudget | null>(null);
  const closedByUser = useRef(false);

  useEffect(() => {
    if (budget !== null) setFirst((previous) => previous ?? budget);
  }, [budget]);

  useEffect(() => {
    if (loading || budget !== null || closedByUser.current) return;
    toast.show({ message: 'Bu bütçe başka bir cihazda silindi.' });
    onClose();
  }, [loading, budget, toast, onClose]);

  if (first === null) return null;
  return (
    <BudgetForm
      tripId={first.trip_id}
      budget={first}
      presetCategory={null}
      onClose={() => {
        closedByUser.current = true;
        onClose();
      }}
      onEditExisting={onEditExisting}
    />
  );
}

function BudgetForm({
  tripId,
  budget,
  presetCategory,
  onClose,
  onEditExisting,
}: {
  tripId: string;
  budget: ExpenseBudget | null;
  presetCategory: ExpenseCategory | null;
  onClose: () => void;
  onEditExisting: (budgetId: string) => void;
}) {
  const theme = useTheme();
  const db = useDb();
  const toast = useToast();
  const { budgets } = useBudgets(tripId);
  const { expenses } = useExpenses(tripId);
  const choices = useMemo(
    () => currencyChoices([...expenses.map((e) => e.currency), ...budgets.map((b) => b.currency)]),
    [expenses, budgets],
  );
  const latest = useMemo(
    () => [...budgets].sort((a, b) => (a.created_at < b.created_at ? 1 : -1))[0]?.currency,
    [budgets],
  );

  const initialCategory = (budget?.category as ExpenseCategory | undefined) ?? presetCategory;
  const defaultCurrency = budget?.currency ?? latest ?? choices[0] ?? 'TRY';
  // The trip's own currencies load after the first render; a new budget follows them until the
  // user picks one, and that follow is not an edit (no discard prompt).
  const [initialCurrency, setInitialCurrency] = useState(defaultCurrency);
  const currencyTouched = useRef(budget !== null);
  const initialAmount = budget
    ? fromMinorUnits(budget.amount_minor, budget.currency).replace('.', ',')
    : '';
  const [category, setCategory] = useState<ExpenseCategory | null>(initialCategory);
  const [currency, setCurrency] = useState(defaultCurrency);
  useEffect(() => {
    if (currencyTouched.current) return;
    setCurrency(defaultCurrency);
    setInitialCurrency(defaultCurrency);
  }, [defaultCurrency]);
  const [amount, setAmount] = useState(initialAmount);
  const [categoryError, setCategoryError] = useState<string | undefined>(undefined);
  const [amountError, setAmountError] = useState<string | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const clash =
    category === null
      ? null
      : (budgets
          .filter(
            (b) =>
              b.category === category &&
              b.currency === currency.trim().toUpperCase() &&
              b.id !== budget?.id,
          )
          .sort((a, b) => (a.id < b.id ? -1 : 1))[0] ?? null);
  const keyChanged =
    budget !== null && (budget.category !== category || budget.currency !== currency);
  const dirty =
    category !== initialCategory || currency !== initialCurrency || amount !== initialAmount;

  const save = async (): Promise<void> => {
    const check = checkAmount(amount, currency);
    if (category === null) setCategoryError('Kategori seç.');
    if (check.error !== null) setAmountError(check.error);
    if (category === null || check.minor === null || clash !== null) return;
    setSaving(true);
    setSaveError(null);
    const code = currency.trim().toUpperCase();
    try {
      if (budget === null) {
        await createBudget(db, { tripId, category, currency: code }, check.minor);
        toast.show({ message: 'Bütçe eklendi' });
      } else {
        await replaceBudget(db, budget.id, { category, currency: code, amountMinor: check.minor });
        toast.show({ message: 'Bütçe kaydedildi' });
      }
      onClose();
    } catch (error) {
      setSaveError(
        error instanceof ValidationError ? error.message : 'Bütçe kaydedilemedi. Tekrar dene.',
      );
      setSaving(false);
    }
  };

  const remove = async (): Promise<void> => {
    if (budget === null) return;
    setConfirmDelete(false);
    try {
      await deleteBudget(db, budget.id);
      toast.show({ message: 'Bütçe silindi' });
      onClose();
    } catch {
      setSaveError('Silinemedi. Tekrar dene.');
    }
  };

  return (
    <FormModalShell
      title={budget === null ? 'Yeni bütçe' : 'Bütçeyi düzenle'}
      canSave={!saving && clash === null && (budget === null || dirty)}
      dirty={dirty}
      saveError={saveError}
      onSave={() => void save()}
      onClose={onClose}
    >
      <CategoryChips
        value={category}
        onChange={(next) => {
          setCategory(next);
          setCategoryError(undefined);
        }}
        error={categoryError}
      />
      {keyChanged ? (
        <Text variant="bodySmall" tone="textMuted">
          Kategori ya da para birimi değişince bütçe yeniden oluşturulur.
        </Text>
      ) : null}

      <CostFields
        label="Bütçe tutarı"
        amount={amount}
        currency={currency}
        onAmountChange={(text) => {
          setAmount(text);
          setAmountError(undefined);
        }}
        onCurrencyChange={(code) => {
          currencyTouched.current = true;
          setCurrency(code);
        }}
        amountError={amountError}
        currencyOptions={choices}
        autoFocus={budget === null}
      />

      {clash !== null && category !== null ? (
        <View style={{ gap: theme.space.xs }} accessibilityLiveRegion="polite">
          <Text variant="bodyMedium" tone="danger">
            {`${expenseCategoryLabel(category)} için zaten bir ${clash.currency} bütçesi var (${formatMoney(clash.amount_minor, clash.currency)}).`}
          </Text>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Onu düzenle"
            onPress={() => onEditExisting(clash.id)}
            style={{ minHeight: theme.minTouchTarget, justifyContent: 'center' }}
          >
            <Text variant="labelLarge" tone="accent">
              Onu düzenle
            </Text>
          </PressableScale>
        </View>
      ) : null}

      {budget !== null ? (
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="Bütçeyi sil"
          onPress={() => setConfirmDelete(true)}
          style={{
            minHeight: theme.minTouchTarget,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text variant="labelLarge" tone="danger">
            Bütçeyi sil
          </Text>
        </PressableScale>
      ) : null}

      <Dialog
        visible={confirmDelete}
        title={`${budget === null ? '' : expenseCategoryLabel(budget.category)} bütçesi silinsin mi?`.trim()}
        message={
          budget === null
            ? undefined
            : `${formatMoney(budget.amount_minor, budget.currency)} bütçe kaldırılır. Harcamalar silinmez.`
        }
        onRequestClose={() => setConfirmDelete(false)}
        actions={[
          { label: 'Sil', tone: 'danger', onPress: () => void remove() },
          { label: 'Vazgeç', onPress: () => setConfirmDelete(false) },
        ]}
      />
    </FormModalShell>
  );
}
