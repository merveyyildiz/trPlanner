import {
  Coffee,
  Cookie,
  Croissant,
  UtensilsCrossed,
  Wine,
  type LucideIcon,
} from 'lucide-react-native';
import { MEAL_TYPES, type MealType } from '@trplanner/shared';

// Turkish labels for the optional meal detail (UX spec "Food"). Chips use the short form; the row
// and sheet badge uses the spoken form ("Akşam yemeği").

export { MEAL_TYPES };

export const MEAL_TYPE_LABEL: Record<MealType, string> = {
  breakfast: 'Kahvaltı',
  brunch: 'Brunch',
  lunch: 'Öğle',
  dinner: 'Akşam',
  coffee: 'Kahve',
  snack: 'Atıştırmalık',
  drinks: 'İçki',
};

export const MEAL_BADGE_LABEL: Record<MealType, string> = {
  breakfast: 'Kahvaltı',
  brunch: 'Brunch',
  lunch: 'Öğle yemeği',
  dinner: 'Akşam yemeği',
  coffee: 'Kahve',
  snack: 'Atıştırmalık',
  drinks: 'İçki',
};

export function mealTypeIcon(type: MealType | null): LucideIcon | null {
  switch (type) {
    case null:
      return null;
    case 'breakfast':
    case 'brunch':
      return Croissant;
    case 'lunch':
    case 'dinner':
      return UtensilsCrossed;
    case 'coffee':
      return Coffee;
    case 'snack':
      return Cookie;
    case 'drinks':
      return Wine;
    default: {
      const unreachable: never = type;
      return unreachable;
    }
  }
}

export function partySizeLabel(size: number): string {
  return `${size} kişi`;
}

/** Hostname of a website for compact display (`cafecentral.at`); the full URL is the link target. */
export function websiteHost(url: string): string {
  const match = /^https?:\/\/([^/?#]+)/i.exec(url);
  const host = match?.[1] ?? url;
  return host.replace(/^www\./i, '');
}
