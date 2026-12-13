import { z } from 'zod';
import { HttpUrlField } from './http-url.js';

// ADR 0018. `meal_details` is the 1:1 detail row of an itinerary item of kind `meal`; its id IS the
// item's id. Reservation time, estimated cost, booking ref/link and location stay on the ITEM and
// are never repeated here. Wire format is snake_case = column names, mirrored in the device schema.

export const MEAL_TYPES = [
  'breakfast',
  'brunch',
  'lunch',
  'dinner',
  'coffee',
  'snack',
  'drinks',
] as const;
export const MealType = z.enum(MEAL_TYPES);
export type MealType = z.infer<typeof MealType>;

export const MEAL_PARTY_SIZE_MAX = 30;

const PartySizeField = z.number().int().min(1).max(MEAL_PARTY_SIZE_MAX);
const WebsiteField = HttpUrlField;

// `id` is the item id and travels as the mutation's entityId, not in the patch. trip_id is
// required (scope + cross-trip check) and immutable.
export const MealDetailsCreatePatch = z.strictObject({
  trip_id: z.uuid(),
  meal_type: MealType.nullable().default(null),
  party_size: PartySizeField.nullable().default(null),
  website: WebsiteField.nullable().default(null),
});
export type MealDetailsCreatePatch = z.infer<typeof MealDetailsCreatePatch>;

export const MealDetailsUpdatePatch = z.strictObject({
  meal_type: MealType.nullable().optional(),
  party_size: PartySizeField.nullable().optional(),
  website: WebsiteField.nullable().optional(),
});
export type MealDetailsUpdatePatch = z.infer<typeof MealDetailsUpdatePatch>;

export const MealDetailsWire = z.object({
  id: z.string(),
  trip_id: z.string(),
  meal_type: MealType.nullable(),
  party_size: z.number().int().nullable(),
  website: z.string().nullable(),
  version: z.number().int(),
  server_seq: z.number().int(),
  created_at: z.string(),
  updated_at: z.string(),
  deleted_at: z.string().nullable(),
});
export type MealDetailsWire = z.infer<typeof MealDetailsWire>;
