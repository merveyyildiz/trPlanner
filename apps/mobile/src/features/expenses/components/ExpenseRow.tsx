import { StyleSheet, View } from 'react-native';
import { AlertTriangle } from 'lucide-react-native';

import { BRAND_ORANGE } from '@/features/itinerary/brand';
import { formatMoney } from '@/features/itinerary/item-format';
import { PressableScale, Text, useTheme, withOpacity } from '@/ui';

import { expenseDateLabel, spokenCategory, spokenMoney } from '../expense-model';
import { expenseCategoryLabel, type Expense } from '../types';
import { CategoryIcon } from './CategoryIcon';

export type ExpenseRowProps = {
  expense: Expense;
  /** Title of the linked record, when there is one. */
  linkTitle: string | null;
  /** Show the date at the start of line 2 (groups outside the trip days). */
  showDate?: boolean;
  /** Leave the link out of line 2 (the sheet section is already about that record). */
  hideLink?: boolean;
  pending: boolean;
  conflicted: boolean;
  onPress: (expense: Expense) => void;
  onDelete?: (expense: Expense) => void;
  /** Place in a bordered card: the first and last rows round the card corners. */
  position?: 'first' | 'middle' | 'last' | 'only' | null;
};

/** One expense: icon, title, `category · link`, amount (UX spec S2.4). A single screen-reader element. */
export function ExpenseRow({
  expense,
  linkTitle,
  showDate = false,
  hideLink = false,
  pending,
  conflicted,
  onPress,
  onDelete,
  position = null,
}: ExpenseRowProps) {
  const theme = useTheme();
  const categoryLabel = expenseCategoryLabel(expense.category);
  const title = expense.title ?? categoryLabel;
  const parts: string[] = [];
  if (showDate && expense.spent_on !== null) parts.push(expenseDateLabel(expense.spent_on, true));
  if (expense.title !== null) parts.push(categoryLabel);
  if (!hideLink && linkTitle !== null) parts.push(linkTitle);
  const secondary = parts.join(' · ');
  const top = position === 'first' || position === 'only';
  const bottom = position === 'last' || position === 'only';
  const amount = formatMoney(expense.amount_minor, expense.currency);

  const spoken = [
    spokenCategory(categoryLabel),
    expense.title,
    !hideLink ? linkTitle : null,
    spokenMoney(expense.amount_minor, expense.currency),
    expense.spent_on !== null ? expenseDateLabel(expense.spent_on, true) : null,
  ]
    .filter((part): part is string => part !== null && part !== '')
    .join(', ');
  const status = conflicted
    ? ' Çakışma var, çözmek için aç.'
    : pending
      ? ' Henüz eşitlenmedi.'
      : '';

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`${spoken}.${status}`}
      accessibilityHint="Harcamayı düzenler"
      accessibilityActions={
        onDelete === undefined
          ? [{ name: 'activate', label: 'Düzenle' }]
          : [
              { name: 'activate', label: 'Düzenle' },
              { name: 'delete', label: 'Sil' },
            ]
      }
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === 'delete') onDelete?.(expense);
        else onPress(expense);
      }}
      onPress={() => onPress(expense)}
      style={[
        styles.row,
        {
          minHeight: 64,
          paddingHorizontal: theme.space.lg,
          paddingVertical: theme.space.sm,
          gap: theme.space.md,
          borderBottomColor: withOpacity(BRAND_ORANGE, 0.2),
          ...(position === null
            ? null
            : {
                marginHorizontal: theme.space.lg,
                borderColor: withOpacity(BRAND_ORANGE, 0.3),
                borderLeftWidth: 1,
                borderRightWidth: 1,
                borderTopWidth: top ? 1 : 0,
                borderBottomWidth: bottom ? 1 : StyleSheet.hairlineWidth,
                borderTopLeftRadius: top ? theme.radius.xl : 0,
                borderTopRightRadius: top ? theme.radius.xl : 0,
                borderBottomLeftRadius: bottom ? theme.radius.xl : 0,
                borderBottomRightRadius: bottom ? theme.radius.xl : 0,
                backgroundColor: theme.color.surfaceRaised,
              }),
        },
      ]}
    >
      <CategoryIcon category={expense.category} shape="square" />
      <View style={styles.flex} importantForAccessibility="no-hide-descendants">
        <Text variant="titleMedium" numberOfLines={1}>
          {title}
        </Text>
        {secondary !== '' ? (
          <Text variant="bodySmall" tone="textMuted" numberOfLines={1}>
            {secondary}
          </Text>
        ) : null}
        {conflicted ? (
          <View style={[styles.status, { gap: theme.space.xs }]}>
            <AlertTriangle size={14} color={theme.color.warning} />
            <Text variant="bodySmall">Çakışma var, çözmek için aç</Text>
          </View>
        ) : pending ? (
          <Text variant="bodySmall" tone="textMuted">
            Henüz eşitlenmedi
          </Text>
        ) : null}
      </View>
      <Text
        variant="labelLarge"
        style={[styles.amount, { fontVariant: ['tabular-nums'] }]}
        importantForAccessibility="no-hide-descendants"
      >
        {amount}
      </Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  flex: { flex: 1 },
  status: { flexDirection: 'row', alignItems: 'center' },
  amount: { textAlign: 'right', flexShrink: 0 },
});
