import { useGlobalSearchParams, useLocalSearchParams } from 'expo-router';
import { EXPENSE_CATEGORIES, type ExpenseCategory } from '@trplanner/shared';

import { ExpensesScreen } from '@/features/expenses/components/ExpensesScreen';

export default function ExpensesRoute() {
  const { tripId } = useGlobalSearchParams<{ tripId: string }>();
  // Local params: the global ones change whenever another tab gains focus, which would remount
  // this screen and reset its view and filter on every tab switch.
  const { link, category } = useLocalSearchParams<{ link?: string; category?: string }>();
  const validCategory = (EXPENSE_CATEGORIES as readonly string[]).includes(category ?? '')
    ? (category as ExpenseCategory)
    : undefined;
  return (
    <ExpensesScreen
      key={`${link ?? ''}|${validCategory ?? ''}`}
      tripId={tripId}
      initialLinkKey={link}
      initialCategory={validCategory}
    />
  );
}
