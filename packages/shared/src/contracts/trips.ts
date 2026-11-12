import { z } from 'zod';
import { isIanaZone, isIsoDate } from '../branded-types.js';

// ---------------------------------------------------------------------------
// Field schemas
// ---------------------------------------------------------------------------

function isRealCalendarDate(value: string): boolean {
  if (!isIsoDate(value)) return false;
  const [y, m, d] = value.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

export const IsoDateField = z.string().refine(isRealCalendarDate, 'must be a date as YYYY-MM-DD');
export const IanaZoneField = z.string().max(64).refine(isIanaZone, 'must be a valid IANA timezone');

const NameField = z.string().trim().min(1).max(200);
const CountryCodeField = z.string().regex(/^[A-Z]{2}$/, 'must be an ISO 3166-1 alpha-2 code');
const LatField = z.number().min(-90).max(90);
const LngField = z.number().min(-180).max(180);
// Fractional-indexing keys are base-62 strings.
const SortKeyField = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[0-9A-Za-z]+$/);
const CoverUrlField = z.url({ protocol: /^https?$/ }).max(2048);

// ---------------------------------------------------------------------------
// Sync patches (snake_case = column names, mirrored in the device SQLite schema).
// Strict so a client can never smuggle user_id / version / server_seq into a patch.
// ---------------------------------------------------------------------------

export const TripCreatePatch = z.strictObject({
  name: NameField,
  start_date: IsoDateField.nullable().default(null),
  end_date: IsoDateField.nullable().default(null),
  primary_timezone: IanaZoneField,
  cover_url: CoverUrlField.nullable().default(null),
});
export type TripCreatePatch = z.infer<typeof TripCreatePatch>;

export const TripUpdatePatch = z.strictObject({
  name: NameField.optional(),
  start_date: IsoDateField.nullable().optional(),
  end_date: IsoDateField.nullable().optional(),
  primary_timezone: IanaZoneField.optional(),
  cover_url: CoverUrlField.nullable().optional(),
});
export type TripUpdatePatch = z.infer<typeof TripUpdatePatch>;

export const DestinationCreatePatch = z.strictObject({
  trip_id: z.uuid(),
  name: NameField,
  country_code: CountryCodeField.nullable().default(null),
  timezone: IanaZoneField,
  lat: LatField.nullable().default(null),
  lng: LngField.nullable().default(null),
  sort_key: SortKeyField,
});
export type DestinationCreatePatch = z.infer<typeof DestinationCreatePatch>;

// trip_id is immutable: moving a destination between trips is not a supported edit.
export const DestinationUpdatePatch = z.strictObject({
  name: NameField.optional(),
  country_code: CountryCodeField.nullable().optional(),
  timezone: IanaZoneField.optional(),
  lat: LatField.nullable().optional(),
  lng: LngField.nullable().optional(),
  sort_key: SortKeyField.optional(),
});
export type DestinationUpdatePatch = z.infer<typeof DestinationUpdatePatch>;

export const TripDayCreatePatch = z.strictObject({
  trip_id: z.uuid(),
  date: IsoDateField,
  timezone: IanaZoneField,
  title: z.string().trim().min(1).max(200).nullable().default(null),
  destination_id: z.uuid().nullable().default(null),
});
export type TripDayCreatePatch = z.infer<typeof TripDayCreatePatch>;

// trip_id and date are immutable; a shifted trip deletes and creates days instead.
export const TripDayUpdatePatch = z.strictObject({
  timezone: IanaZoneField.optional(),
  title: z.string().trim().min(1).max(200).nullable().optional(),
  destination_id: z.uuid().nullable().optional(),
});
export type TripDayUpdatePatch = z.infer<typeof TripDayUpdatePatch>;

// ---------------------------------------------------------------------------
// REST response DTOs (camelCase, no user_id / server_seq / deleted_at)
// ---------------------------------------------------------------------------

export const TripDto = z.object({
  id: z.string(),
  name: z.string(),
  startDate: z.string().nullable(),
  endDate: z.string().nullable(),
  primaryTimezone: z.string(),
  coverUrl: z.string().nullable(),
  version: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type TripDto = z.infer<typeof TripDto>;

export const DestinationDto = z.object({
  id: z.string(),
  tripId: z.string(),
  name: z.string(),
  countryCode: z.string().nullable(),
  timezone: z.string(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  sortKey: z.string(),
  version: z.number().int(),
});
export type DestinationDto = z.infer<typeof DestinationDto>;

export const TripDayDto = z.object({
  id: z.string(),
  tripId: z.string(),
  date: z.string(),
  timezone: z.string(),
  title: z.string().nullable(),
  destinationId: z.string().nullable(),
  version: z.number().int(),
});
export type TripDayDto = z.infer<typeof TripDayDto>;

export const TripListResponse = z.object({ trips: z.array(TripDto) });
export type TripListResponse = z.infer<typeof TripListResponse>;

export const TripDetailResponse = z.object({
  trip: TripDto,
  destinations: z.array(DestinationDto),
  days: z.array(TripDayDto),
});
export type TripDetailResponse = z.infer<typeof TripDetailResponse>;

export const TripIdParams = z.object({ id: z.uuid() });
export type TripIdParams = z.infer<typeof TripIdParams>;
