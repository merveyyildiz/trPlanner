import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { fromMinorUnits, todayIn, type ExpenseCategory, type IanaZone } from '@trplanner/shared';
import { Link2, X } from 'lucide-react-native';

import { useDb } from '@/features/data/DatabaseProvider';
import { CostFields } from '@/features/itinerary/components/CostFields';
import { FormModalShell } from '@/features/itinerary/components/FormModalShell';
import { useTripDetail } from '@/features/trips/use-trips';
import { Dialog, PressableScale, Text, TextField, useTheme, useToast } from '@/ui';

import {
  currencyChoices,
  FIELD_ORDER,
  NOTE_MAX,
  TITLE_MAX,
  validateExpense,
  type ExpenseFormErrors,
  type ExpenseFormValues,
} from '../expense-form';
import { expenseDateLabel } from '../expense-model';
import { useLinkOptions, type LinkOption } from '../link-options';
import { createExpense, deleteExpense, updateExpense, ValidationError } from '../operations';
import { getLiveExpense } from '../repository';
import { expenseCategoryLabel, expenseTargetKey, type Expense, type ExpenseTarget } from '../types';
import { useBudgets, useExpense, useExpenses, usePendingExpenseIds } from '../use-expenses';
import { CategoryChips } from './CategoryChips';
import { DateSheet } from './DateSheet';
import { LinkSheet } from './LinkSheet';

export type ExpenseFormMode =
  | { kind: 'create'; tripId: string; link?: ExpenseTarget | null }
  | { kind: 'edit'; expenseId: string };

export type ExpenseFormModalProps = {
  mode: ExpenseFormMode;
  /** `Uçuş TK1035 için`, shown when the form was opened from a record's sheet. */
  contextLabel?: string;
  onClose: () => void;
};

/**
 * Add / edit an expense (UX spec S4). In-screen modal like the note editor: it opens from the
 * tab and from several sheets. An edit closes itself with a toast when the expense or what it is
 * linked to disappears on another device.
 */
export function ExpenseFormModal({ mode, contextLabel, onClose }: ExpenseFormModalProps) {
  if (mode.kind === 'create') {
    return (
      <ExpenseForm
        tripId={mode.tripId}
        expense={null}
        initialLink={mode.link ?? null}
        contextLabel={contextLabel}
        onClose={onClose}
      />
    );
  }
  return <EditLoader expenseId={mode.expenseId} contextLabel={contextLabel} onClose={onClose} />;
}

function EditLoader({
  expenseId,
  contextLabel,
  onClose,
}: {
  expenseId: string;
  contextLabel?: string;
  onClose: () => void;
}) {
  const db = useDb();
  const toast = useToast();
  const { expense, loading } = useExpense(expenseId);
  // The form takes its initial values once; later live updates must not overwrite what is typed.
  const [first, setFirst] = useState<Expense | null>(null);
  const closedByUser = useRef(false);

  useEffect(() => {
    if (expense !== null) setFirst((previous) => previous ?? expense);
  }, [expense]);

  useEffect(() => {
    if (loading || expense !== null || closedByUser.current) return;
    void getLiveExpense(db, expenseId).then((raw) => {
      toast.show({
        message:
          raw === null
            ? 'Bu harcama başka bir cihazda silindi.'
            : 'Bu harcamanın bağlı olduğu kayıt silindi.',
      });
      onClose();
    });
  }, [loading, expense, db, expenseId, toast, onClose]);

  if (first === null) return null;
  return (
    <ExpenseForm
      tripId={first.trip_id}
      expense={first}
      initialLink={null}
      contextLabel={contextLabel}
      onClose={() => {
        closedByUser.current = true;
        onClose();
      }}
      onWillDelete={() => {
        closedByUser.current = true;
      }}
    />
  );
}

type FormProps = {
  tripId: string;
  expense: Expense | null;
  initialLink: ExpenseTarget | null;
  contextLabel?: string;
  onClose: () => void;
  onWillDelete?: () => void;
};

const PLANNED_NOTE = 'Planlanan ücretten dolduruldu. Gerçekte ödediğin tutarı yaz.';

function plainAmount(minor: number, currency: string): string {
  return fromMinorUnits(minor, currency).replace('.', ',');
}

function ExpenseForm({
  tripId,
  expense,
  initialLink,
  contextLabel,
  onClose,
  onWillDelete,
}: FormProps) {
  const theme = useTheme();
  const db = useDb();
  const toast = useToast();
  const { trip, days } = useTripDetail(tripId);
  const { expenses: tripExpenses, loading: expensesLoading } = useExpenses(tripId);
  const {
    options,
    loading: linksLoading,
    error: linksError,
    refresh,
  } = useLinkOptions(tripId, days);
  const pendingIds = usePendingExpenseIds();

  const isEdit = expense !== null;
  const initialLinkKey = expense
    ? expense.item_id !== null
      ? `item:${expense.item_id}`
      : expense.stay_id !== null
        ? `stay:${expense.stay_id}`
        : 'none'
    : expenseTargetKey(initialLink);
  const startOption = options.find((o) => o.key === initialLinkKey) ?? null;

  const { budgets } = useBudgets(tripId);
  const used = useMemo(
    () => [...tripExpenses.map((e) => e.currency), ...budgets.map((b) => b.currency)],
    [tripExpenses, budgets],
  );
  const choices = useMemo(() => currencyChoices(used), [used]);
  const latestCurrency = useMemo(
    () =>
      tripExpenses.reduce<Expense | null>(
        (best, e) => (best === null || e.created_at > best.created_at ? e : best),
        null,
      )?.currency ?? null,
    [tripExpenses],
  );

  const today = useMemo(() => {
    if (trip === null) return null;
    const date = todayIn(trip.primary_timezone as IanaZone, new Date());
    return days.some((d) => d.date === date) ? date : null;
  }, [trip, days]);

  const [values, setValues] = useState<ExpenseFormValues>(() => ({
    amount: expense ? plainAmount(expense.amount_minor, expense.currency) : '',
    currency: expense?.currency ?? '',
    category: expense ? (expense.category as ExpenseCategory) : null,
    spentOn: expense?.spent_on ?? null,
    link: expense
      ? expense.item_id !== null
        ? { kind: 'item', itemId: expense.item_id }
        : expense.stay_id !== null
          ? { kind: 'stay', stayId: expense.stay_id }
          : null
      : initialLink,
    title: expense?.title ?? '',
    note: expense?.note ?? '',
  }));
  const initial = useRef(values);
  const touched = useRef({ category: isEdit, date: isEdit, currency: isEdit });
  const [plannedNote, setPlannedNote] = useState(false);
  const [errors, setErrors] = useState<ExpenseFormErrors>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [datePicker, setDatePicker] = useState(false);
  const [linkPicker, setLinkPicker] = useState(false);
  const seeded = useRef(false);

  // Defaults that need loaded data (new expense only): currency, the date and the link record's
  // category/amount. One pass, once trip, links and the trip's expenses have all loaded; it never
  // runs again, so a later sync cannot change what the user sees or typed.
  useEffect(() => {
    if (isEdit || seeded.current || trip === null || linksLoading || expensesLoading) return;
    seeded.current = true;
    const next: ExpenseFormValues = { ...values };
    const planned =
      startOption !== null && startOption.costMinor !== null && startOption.costCurrency !== null;
    if (startOption !== null) {
      next.category = startOption.category;
      next.spentOn = startOption.date;
      if (planned && startOption.costMinor !== null && startOption.costCurrency !== null) {
        next.amount = plainAmount(startOption.costMinor, startOption.costCurrency);
        next.currency = startOption.costCurrency;
      }
    } else {
      next.spentOn = today;
    }
    if (next.currency === '') next.currency = latestCurrency ?? 'TRY';
    initial.current = next;
    setPlannedNote(planned);
    setValues(next);
  }, [isEdit, trip, linksLoading, expensesLoading, startOption, today, latestCurrency]);

  const dirty =
    values.amount !== initial.current.amount ||
    values.currency !== initial.current.currency ||
    values.category !== initial.current.category ||
    values.spentOn !== initial.current.spentOn ||
    expenseTargetKey(values.link) !== expenseTargetKey(initial.current.link) ||
    values.title !== initial.current.title ||
    values.note !== initial.current.note;

  const set = <K extends keyof ExpenseFormValues>(key: K, value: ExpenseFormValues[K]): void => {
    setValues((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
    setSaveError(null);
  };

  const pickLink = (option: LinkOption | null): void => {
    setLinkPicker(false);
    const next = { ...values, link: option?.target ?? null };
    if (option !== null) {
      if (!touched.current.category && option.category !== null) next.category = option.category;
      if (!touched.current.date && option.date !== null) next.spentOn = option.date;
      if (
        values.amount.trim() === '' &&
        option.costMinor !== null &&
        option.costCurrency !== null
      ) {
        next.amount = plainAmount(option.costMinor, option.costCurrency);
        next.currency = option.costCurrency;
        setPlannedNote(true);
      }
    }
    setValues(next);
  };

  const save = useCallback(async (): Promise<void> => {
    const result = validateExpense(values);
    if (!result.ok) {
      setErrors(result.errors);
      // The shell shows saveError at the top, so the first problem is visible whatever the scroll.
      const first = FIELD_ORDER.map((field) => result.errors[field]).find((m) => m !== undefined);
      setSaveError(first ?? null);
      return;
    }
    const { value } = result;
    setSaving(true);
    setSaveError(null);
    try {
      if (expense === null) {
        await createExpense(db, {
          tripId,
          category: value.category,
          amountMinor: value.amountMinor,
          currency: value.currency,
          spentOn: value.spentOn,
          title: value.title,
          note: value.note,
          link: value.link,
        });
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        toast.show({ message: 'Harcama eklendi' });
      } else {
        await updateExpense(db, expense.id, {
          category: value.category,
          amount: { minor: value.amountMinor, currency: value.currency },
          link: value.link,
          spentOn: value.spentOn,
          title: value.title,
          note: value.note,
        });
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        toast.show({ message: 'Harcama kaydedildi' });
      }
      onClose();
    } catch (error) {
      setSaveError(
        error instanceof ValidationError ? error.message : 'Harcama kaydedilemedi. Tekrar dene.',
      );
      setSaving(false);
    }
  }, [values, expense, db, tripId, toast, onClose]);

  const remove = async (): Promise<void> => {
    if (expense === null) return;
    setConfirmDelete(false);
    try {
      onWillDelete?.();
      await deleteExpense(db, expense.id);
      toast.show({ message: 'Harcama silindi' });
      onClose();
    } catch {
      setSaveError('Silinemedi. Tekrar dene.');
    }
  };

  const selectedOption = options.find((o) => o.key === expenseTargetKey(values.link)) ?? null;
  const dateLabel =
    values.spentOn === null
      ? 'Tarih yok'
      : `${expenseDateLabel(values.spentOn, !days.some((d) => d.date === values.spentOn))}${dayNumber(days, values.spentOn)}`;
  const isPending = expense !== null && (expense.version === 0 || pendingIds.has(expense.id));

  return (
    <FormModalShell
      title={isEdit ? 'Harcamayı düzenle' : 'Yeni harcama'}
      canSave={!saving && (!isEdit || dirty)}
      dirty={dirty}
      saveError={saveError}
      onSave={() => void save()}
      onClose={onClose}
    >
      {contextLabel !== undefined ? (
        <Text variant="bodySmall" tone="textMuted">
          {contextLabel}
        </Text>
      ) : null}

      <CostFields
        label="Tutar"
        amount={values.amount}
        currency={values.currency}
        onAmountChange={(text) => set('amount', text)}
        onCurrencyChange={(code) => {
          touched.current.currency = true;
          set('currency', code);
        }}
        amountError={errors.amount}
        currencyError={errors.currency}
        currencyOptions={choices}
        note={plannedNote ? PLANNED_NOTE : undefined}
        autoFocus={!isEdit}
      />

      <CategoryChips
        value={values.category}
        onChange={(category) => {
          touched.current.category = true;
          set('category', category);
        }}
        error={errors.category}
      />

      <FieldRow
        label="Tarih"
        value={dateLabel}
        muted={values.spentOn === null}
        accessibilityLabel={`Tarih, ${dateLabel}`}
        onPress={() => setDatePicker(true)}
      />

      <FieldRow
        label="Bağlantı"
        value={selectedOption?.title ?? (values.link === null ? 'Bağlantı yok' : 'Bağlı kayıt')}
        muted={values.link === null}
        icon={<Link2 size={16} color={theme.color.textMuted} />}
        accessibilityLabel={`Bağlantı, ${selectedOption?.title ?? 'Bağlantı yok'}`}
        onPress={() => setLinkPicker(true)}
        trailing={
          values.link !== null ? (
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel="Bağlantıyı kaldır"
              onPress={() => set('link', null)}
              style={[
                styles.clear,
                { minHeight: theme.minTouchTarget, minWidth: theme.minTouchTarget },
              ]}
            >
              <X size={18} color={theme.color.textMuted} />
            </PressableScale>
          ) : null
        }
      />

      <View style={{ gap: theme.space.xs }}>
        <TextField
          label="Başlık"
          value={values.title}
          onChangeText={(text) => set('title', text)}
          maxLength={TITLE_MAX}
          placeholder={`Örn. ${values.category === null ? 'Yeme & içme' : categoryName(values.category)}`}
          returnKeyType="next"
          error={errors.title}
        />
        <Text variant="bodySmall" tone="textMuted">
          Boş bırakırsan kategori adı görünür.
        </Text>
      </View>

      <View style={{ gap: theme.space.xs }}>
        <Text variant="labelLarge" tone={errors.note === undefined ? 'textMuted' : 'danger'}>
          Not
        </Text>
        <TextInput
          accessibilityLabel="Not"
          value={values.note}
          onChangeText={(text) => set('note', text)}
          multiline
          maxLength={NOTE_MAX}
          textAlignVertical="top"
          placeholderTextColor={theme.color.textMuted}
          style={[
            theme.type.bodyLarge,
            styles.noteInput,
            {
              color: theme.color.text,
              backgroundColor: theme.color.surface,
              borderColor: errors.note === undefined ? theme.color.border : theme.color.danger,
              borderRadius: theme.radius.lg,
              padding: theme.space.md,
            },
          ]}
        />
        {values.note.length > 1800 ? (
          <Text variant="labelMedium" tone="textMuted" accessibilityLiveRegion="polite">
            {values.note.length} / {NOTE_MAX}
          </Text>
        ) : null}
        {errors.note !== undefined ? (
          <Text variant="bodySmall" tone="danger" accessibilityRole="alert">
            {errors.note}
          </Text>
        ) : null}
      </View>

      {isEdit && isPending ? (
        <Text variant="labelMedium" tone="textMuted">
          Henüz eşitlenmedi
        </Text>
      ) : null}

      {isEdit ? (
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="Harcamayı sil"
          onPress={() => setConfirmDelete(true)}
          style={[styles.delete, { minHeight: theme.minTouchTarget }]}
        >
          <Text variant="labelLarge" tone="danger">
            Harcamayı sil
          </Text>
        </PressableScale>
      ) : null}

      <DateSheet
        visible={datePicker}
        days={days}
        today={today}
        value={values.spentOn}
        onSelect={(date) => {
          touched.current.date = true;
          set('spentOn', date);
          setDatePicker(false);
        }}
        onDismiss={() => setDatePicker(false)}
      />
      <LinkSheet
        visible={linkPicker}
        options={options}
        loading={linksLoading}
        error={linksError !== null}
        onRetry={refresh}
        selectedKey={expenseTargetKey(values.link)}
        onSelect={pickLink}
        onDismiss={() => setLinkPicker(false)}
      />

      <Dialog
        visible={confirmDelete}
        title="Harcama silinsin mi?"
        message={
          expense === null
            ? undefined
            : `${categoryName(expense.category as ExpenseCategory)} · ${plainAmount(expense.amount_minor, expense.currency)} ${expense.currency}${expense.spent_on === null ? '' : ` · ${expenseDateLabel(expense.spent_on, false)}`}. Bu cihazdan ve eşitlenince diğer cihazlardan kaldırılır.`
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

function dayNumber(days: readonly { date: string }[], date: string): string {
  const sorted = days.map((d) => d.date).sort();
  const index = sorted.indexOf(date);
  return index === -1 ? '' : ` · Gün ${index + 1}`;
}

function categoryName(category: ExpenseCategory): string {
  return expenseCategoryLabel(category);
}

export function FieldRow({
  label,
  value,
  muted,
  icon,
  trailing,
  accessibilityLabel,
  onPress,
}: {
  label: string;
  value: string;
  muted: boolean;
  icon?: React.ReactNode;
  trailing?: React.ReactNode;
  accessibilityLabel: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <View style={{ gap: theme.space.xs }}>
      <Text variant="labelLarge" tone="textMuted">
        {label}
      </Text>
      <View style={styles.fieldWrap}>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel}
          accessibilityHint="Seçmek için açar"
          onPress={onPress}
          style={[
            styles.field,
            {
              minHeight: theme.minTouchTarget,
              borderRadius: theme.radius.lg,
              borderColor: theme.color.border,
              backgroundColor: theme.color.surface,
              paddingHorizontal: theme.space.md,
              gap: theme.space.sm,
            },
          ]}
        >
          {icon}
          <Text
            variant="bodyLarge"
            tone={muted ? 'textMuted' : 'text'}
            style={styles.flex}
            numberOfLines={1}
          >
            {value}
          </Text>
        </PressableScale>
        {trailing}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  fieldWrap: { flexDirection: 'row', alignItems: 'center' },
  field: { flex: 1, flexDirection: 'row', alignItems: 'center', borderWidth: 1 },
  clear: { alignItems: 'center', justifyContent: 'center' },
  noteInput: { minHeight: 96, borderWidth: 1 },
  delete: { alignItems: 'center', justifyContent: 'center' },
});
