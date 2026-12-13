import { z } from 'zod';
import type { IanaZone, LocalDateTime } from '../branded-types.js';
import { isLocalDateTime } from '../branded-types.js';
import { toInstant } from '../time/conversions.js';
import { HttpUrlField } from './http-url.js';
import { IanaZoneField } from './trips.js';

// ADR 0012. Wire format is snake_case = column names, mirrored in the device SQLite schema.

export const ITEM_KINDS = ['place', 'meal', 'transport', 'stay_event', 'activity', 'note'] as const;
export const ItemKind = z.enum(ITEM_KINDS);
export type ItemKind = z.infer<typeof ItemKind>;

function isRealLocalDateTime(value: string): boolean {
  if (!isLocalDateTime(value)) return false;
  const [datePart, timePart] = value.split('T') as [string, string];
  const [y, m, d] = datePart.split('-').map(Number) as [number, number, number];
  const [h, min] = timePart.split(':').map(Number) as [number, number];
  if (h > 23 || min > 59) return false;
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** Wall-clock `YYYY-MM-DDTHH:mm`, a real calendar date and a real clock time. */
export const LocalDateTimeField = z
  .string()
  .refine(isRealLocalDateTime, 'must be a local datetime as YYYY-MM-DDTHH:mm');

const TitleField = z.string().trim().min(1).max(200);
const DescriptionField = z.string().max(5000);
const DurationField = z.number().int().min(1).max(10080);
const LocationTextField = z.string().max(500);
const CostMinorField = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const CostCurrencyField = z.string().regex(/^[A-Z]{3}$/, 'must be an ISO 4217 code');
const BookingRefField = z.string().max(100);
const BookingUrlField = HttpUrlField;
const SortKeyField = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[0-9A-Za-z]+$/);

// ---------------------------------------------------------------------------
// Cross-field rules
// ---------------------------------------------------------------------------

export interface ItemTiming {
  start_local: string | null;
  start_tz: string | null;
  end_local: string | null;
  end_tz: string | null;
}

/**
 * First violated timing rule of a fully specified item, or null. Used by the create schema, by the
 * API service on the merged row for updates, and by the device before it writes.
 * "End not before start" compares instants because the two ends may be in different zones.
 */
export function itemTimingIssue(t: ItemTiming): string | null {
  if ((t.start_local === null) !== (t.start_tz === null)) {
    return 'start_local and start_tz must be set together';
  }
  if ((t.end_local === null) !== (t.end_tz === null)) {
    return 'end_local and end_tz must be set together';
  }
  if (t.end_local !== null && t.start_local === null) return 'end requires a start';
  if (
    t.start_local !== null &&
    t.start_tz !== null &&
    t.end_local !== null &&
    t.end_tz !== null &&
    isRealLocalDateTime(t.start_local) &&
    isRealLocalDateTime(t.end_local)
  ) {
    const start = Date.parse(
      toInstant(t.start_local as LocalDateTime, t.start_tz as IanaZone).instant,
    );
    const end = Date.parse(toInstant(t.end_local as LocalDateTime, t.end_tz as IanaZone).instant);
    if (end < start) return 'end must not be before start';
  }
  return null;
}

/** Money is both-or-neither (DB CHECK mirror). */
export function itemCostIssue(c: {
  cost_minor: number | null;
  cost_currency: string | null;
}): string | null {
  return (c.cost_minor === null) !== (c.cost_currency === null)
    ? 'cost_minor and cost_currency must be set together'
    : null;
}

type PatchCtx = z.RefinementCtx;

function fail(ctx: PatchCtx, path: string, message: string): void {
  ctx.addIssue({ code: 'custom', message, path: [path] });
}

// In a partial patch a pair must travel together (both keys present, same nullness) so the
// server never needs the stored row to judge the pair; the instant check needs all four values
// and otherwise runs in the service on the merged row.
function checkPatchPair(ctx: PatchCtx, a: unknown, b: unknown, pathA: string, pathB: string): void {
  if (a === undefined && b === undefined) return;
  if (a === undefined || b === undefined || (a === null) !== (b === null)) {
    fail(ctx, pathA, `${pathA} and ${pathB} must be sent together`);
  }
}

// ---------------------------------------------------------------------------
// Sync patches
// ---------------------------------------------------------------------------

export const ItineraryItemCreatePatch = z
  .strictObject({
    trip_id: z.uuid(),
    day_id: z.uuid().nullable().default(null),
    kind: ItemKind,
    title: TitleField,
    description: DescriptionField.nullable().default(null),
    start_local: LocalDateTimeField.nullable().default(null),
    start_tz: IanaZoneField.nullable().default(null),
    end_local: LocalDateTimeField.nullable().default(null),
    end_tz: IanaZoneField.nullable().default(null),
    duration_minutes: DurationField.nullable().default(null),
    location_text: LocationTextField.nullable().default(null),
    cost_minor: CostMinorField.nullable().default(null),
    cost_currency: CostCurrencyField.nullable().default(null),
    booking_ref: BookingRefField.nullable().default(null),
    booking_url: BookingUrlField.nullable().default(null),
    sort_key: SortKeyField,
  })
  .superRefine((v, ctx) => {
    const timing = itemTimingIssue(v);
    if (timing) fail(ctx, 'start_local', timing);
    const cost = itemCostIssue(v);
    if (cost) fail(ctx, 'cost_minor', cost);
  });
export type ItineraryItemCreatePatch = z.infer<typeof ItineraryItemCreatePatch>;

// trip_id is immutable. day_id changes are moves (null = ideas).
export const ItineraryItemUpdatePatch = z
  .strictObject({
    day_id: z.uuid().nullable().optional(),
    kind: ItemKind.optional(),
    title: TitleField.optional(),
    description: DescriptionField.nullable().optional(),
    start_local: LocalDateTimeField.nullable().optional(),
    start_tz: IanaZoneField.nullable().optional(),
    end_local: LocalDateTimeField.nullable().optional(),
    end_tz: IanaZoneField.nullable().optional(),
    duration_minutes: DurationField.nullable().optional(),
    location_text: LocationTextField.nullable().optional(),
    cost_minor: CostMinorField.nullable().optional(),
    cost_currency: CostCurrencyField.nullable().optional(),
    booking_ref: BookingRefField.nullable().optional(),
    booking_url: BookingUrlField.nullable().optional(),
    sort_key: SortKeyField.optional(),
  })
  .superRefine((v, ctx) => {
    checkPatchPair(ctx, v.start_local, v.start_tz, 'start_local', 'start_tz');
    checkPatchPair(ctx, v.end_local, v.end_tz, 'end_local', 'end_tz');
    checkPatchPair(ctx, v.cost_minor, v.cost_currency, 'cost_minor', 'cost_currency');
    if (v.end_local != null && v.start_local === null)
      fail(ctx, 'end_local', 'end requires a start');
    if (v.start_local != null && v.start_tz != null && v.end_local != null && v.end_tz != null) {
      const timing = itemTimingIssue({
        start_local: v.start_local,
        start_tz: v.start_tz,
        end_local: v.end_local,
        end_tz: v.end_tz,
      });
      if (timing) fail(ctx, 'start_local', timing);
    }
  });
export type ItineraryItemUpdatePatch = z.infer<typeof ItineraryItemUpdatePatch>;

// ---------------------------------------------------------------------------
// Wire row (what pull and conflict results carry; no user_id)
// ---------------------------------------------------------------------------

export const ItineraryItemWire = z.object({
  id: z.string(),
  trip_id: z.string(),
  day_id: z.string().nullable(),
  kind: ItemKind,
  title: z.string(),
  description: z.string().nullable(),
  start_local: z.string().nullable(),
  start_tz: z.string().nullable(),
  end_local: z.string().nullable(),
  end_tz: z.string().nullable(),
  duration_minutes: z.number().int().nullable(),
  location_text: z.string().nullable(),
  cost_minor: z.number().int().nullable(),
  cost_currency: z.string().nullable(),
  booking_ref: z.string().nullable(),
  booking_url: z.string().nullable(),
  sort_key: z.string(),
  version: z.number().int(),
  server_seq: z.number().int(),
  created_at: z.string(),
  updated_at: z.string(),
  deleted_at: z.string().nullable(),
});
export type ItineraryItemWire = z.infer<typeof ItineraryItemWire>;
