import type { ExpenseCategory } from '@trplanner/shared';
import {
  BedDouble,
  Plane,
  Receipt,
  Shapes,
  ShoppingBag,
  Ticket,
  UtensilsCrossed,
  type LucideIcon,
} from 'lucide-react-native';

import type { SemanticColors } from '@/ui';

// Category table of the UX spec (S3): existing tokens only, never colour alone (the label is
// always next to the icon).
export interface CategoryStyle {
  Icon: LucideIcon;
  /** Icon colour. */
  strong: keyof SemanticColors;
  /** Source of the 15% tint behind the icon. */
  tint: keyof SemanticColors;
}

export const CATEGORY_STYLES: Record<ExpenseCategory, CategoryStyle> = {
  accommodation: { Icon: BedDouble, strong: 'kindStayEvent', tint: 'kindStayEvent' },
  transport: { Icon: Plane, strong: 'kindTransport', tint: 'kindTransport' },
  food: { Icon: UtensilsCrossed, strong: 'kindMealStrong', tint: 'kindMeal' },
  activities: { Icon: Ticket, strong: 'kindActivity', tint: 'kindActivity' },
  shopping: { Icon: ShoppingBag, strong: 'textMuted', tint: 'textMuted' },
  fees: { Icon: Receipt, strong: 'textMuted', tint: 'textMuted' },
  other: { Icon: Shapes, strong: 'textMuted', tint: 'textMuted' },
};
