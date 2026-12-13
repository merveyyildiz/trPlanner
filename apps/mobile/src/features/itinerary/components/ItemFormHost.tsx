import { useMealDetail } from '@/features/meals/use-meal';

import { ItemFormModal, type ItemFormModalProps } from './ItemFormModal';

/**
 * Mounts the item form once the meal detail of the edited item (if any) has been read: the form
 * takes its initial values once, so a detail arriving later would be ignored. A fresh hook
 * instance per open starts in its loading state, which is what makes this wait reliable.
 */
function MealAwareItemForm(props: Omit<ItemFormModalProps, 'meal'> & { itemId: string }) {
  const { meal, loading } = useMealDetail(props.itemId);
  if (loading) {
    return null;
  }
  return <ItemFormModal {...props} meal={meal} />;
}

export function ItemFormHost(props: Omit<ItemFormModalProps, 'meal'>) {
  if (props.item !== null && props.item.kind === 'meal') {
    return <MealAwareItemForm {...props} itemId={props.item.id} />;
  }
  return <ItemFormModal {...props} />;
}
