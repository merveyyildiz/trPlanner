import { MealDetailsWire, MEAL_TYPES, type MealType } from '@trplanner/shared';

// The local row is exactly the wire row; one schema validates pull pages and SQLite reads.
export const MealDetailRowSchema = MealDetailsWire;
export type MealDetail = MealDetailsWire;
export { MEAL_TYPES };
export type { MealType };
