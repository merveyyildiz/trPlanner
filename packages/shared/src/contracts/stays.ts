import { z } from 'zod';
import { HttpUrlField } from './http-url.js';
import { IanaZoneField, IsoDateField } from './trips.js';

// ADR 0018 part 3. Only the stay is stored; check-in, check-out and the "staying at" band are
// derived (domain/derived-rows.ts). A hotel has one zone, dates are required, times optional.
// Keeping stays inside the trip's dates is a UI rule: a server rule would turn an offline trip-date
// edit on another device into a permanently rejected stay mutation.

const NameField = z.string().trim().min(1).max(200);
const AddressField = z.string().max(500);
const ClockTimeField = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, 'must be HH:mm');
const CostMinorField = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const CostCurrencyField = z.string().regex(/^[A-Z]{3}$/, 'must be an ISO 4217 code');
const BookingRefField = z.string().max(100);
const BookingUrlField = HttpUrlField;

export interface StayDates {
  check_in_date: string;
  check_out_date: string;
}

/** Check-out must be on a later calendar day (a stay is at least one night). ISO dates sort as text. */
export function stayDatesIssue(s: StayDates): string | null {
  return s.check_out_date > s.check_in_date ? null : 'check_out_date must be after check_in_date';
}

export function stayCostIssue(c: {
  cost_minor: number | null;
  cost_currency: string | null;
}): string | null {
  return (c.cost_minor === null) !== (c.cost_currency === null)
    ? 'cost_minor and cost_currency must be set together'
    : null;
}

export const StayCreatePatch = z
  .strictObject({
    trip_id: z.uuid(),
    name: NameField,
    address: AddressField.nullable().default(null),
    timezone: IanaZoneField,
    check_in_date: IsoDateField,
    check_in_time: ClockTimeField.nullable().default(null),
    check_out_date: IsoDateField,
    check_out_time: ClockTimeField.nullable().default(null),
    booking_ref: BookingRefField.nullable().default(null),
    booking_url: BookingUrlField.nullable().default(null),
    cost_minor: CostMinorField.nullable().default(null),
    cost_currency: CostCurrencyField.nullable().default(null),
  })
  .superRefine((v, ctx) => {
    const dates = stayDatesIssue(v);
    if (dates) ctx.addIssue({ code: 'custom', message: dates, path: ['check_out_date'] });
    const cost = stayCostIssue(v);
    if (cost) ctx.addIssue({ code: 'custom', message: cost, path: ['cost_minor'] });
  });
export type StayCreatePatch = z.infer<typeof StayCreatePatch>;

// trip_id is immutable. Pairs and date order are re-checked by the service on the merged row.
export const StayUpdatePatch = z
  .strictObject({
    name: NameField.optional(),
    address: AddressField.nullable().optional(),
    timezone: IanaZoneField.optional(),
    check_in_date: IsoDateField.optional(),
    check_in_time: ClockTimeField.nullable().optional(),
    check_out_date: IsoDateField.optional(),
    check_out_time: ClockTimeField.nullable().optional(),
    booking_ref: BookingRefField.nullable().optional(),
    booking_url: BookingUrlField.nullable().optional(),
    cost_minor: CostMinorField.nullable().optional(),
    cost_currency: CostCurrencyField.nullable().optional(),
  })
  .superRefine((v, ctx) => {
    const { cost_minor: a, cost_currency: b } = v;
    if (
      (a !== undefined || b !== undefined) &&
      (a === undefined || b === undefined || (a === null) !== (b === null))
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'cost_minor and cost_currency must be sent together',
        path: ['cost_minor'],
      });
    }
    if (v.check_in_date !== undefined && v.check_out_date !== undefined) {
      const dates = stayDatesIssue({
        check_in_date: v.check_in_date,
        check_out_date: v.check_out_date,
      });
      if (dates) ctx.addIssue({ code: 'custom', message: dates, path: ['check_out_date'] });
    }
  });
export type StayUpdatePatch = z.infer<typeof StayUpdatePatch>;

export const StayWire = z.object({
  id: z.string(),
  trip_id: z.string(),
  name: z.string(),
  address: z.string().nullable(),
  timezone: z.string(),
  check_in_date: z.string(),
  check_in_time: z.string().nullable(),
  check_out_date: z.string(),
  check_out_time: z.string().nullable(),
  booking_ref: z.string().nullable(),
  booking_url: z.string().nullable(),
  cost_minor: z.number().int().nullable(),
  cost_currency: z.string().nullable(),
  version: z.number().int(),
  server_seq: z.number().int(),
  created_at: z.string(),
  updated_at: z.string(),
  deleted_at: z.string().nullable(),
});
export type StayWire = z.infer<typeof StayWire>;
