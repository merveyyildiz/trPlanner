import { z } from 'zod';

// ADR 0016 / 0018. `transport` is a 1:1 detail row of an itinerary item of kind `transport`; its id
// IS the item's id. Departure and arrival times live on the ITEM (start_* = departure, end_* =
// arrival, each with its own IANA zone) and are never repeated here. Wire format is snake_case =
// column names, mirrored in the device SQLite schema.

export const TRANSPORT_MODES = ['flight', 'train', 'bus', 'ferry', 'car', 'other'] as const;
export const TransportMode = z.enum(TRANSPORT_MODES);
export type TransportMode = z.infer<typeof TransportMode>;

// UI upper-cases; "3 letters for flights" is a form hint only, so a typo never blocks saving.
const CodeField = z.string().regex(/^[A-Z0-9]{2,8}$/, 'must be 2-8 uppercase letters or digits');
const NameField = z.string().max(200);
const CarrierField = z.string().max(100);
const ShortField = z.string().max(50);

export const TRANSPORT_DETAIL_FIELDS = [
  'carrier',
  'number',
  'from_name',
  'to_name',
  'from_code',
  'to_code',
  'terminal',
  'gate',
  'platform',
  'coach',
  'seat',
  'travel_class',
] as const;
export type TransportDetailField = (typeof TRANSPORT_DETAIL_FIELDS)[number];

/**
 * Which detail fields a mode's form and detail view show (ADR 0016). Presentation only: the server
 * accepts any field for any mode so an offline mode change can never make a mutation permanently
 * rejected, and switching mode hides values without destroying them.
 */
export const TRANSPORT_FIELDS_BY_MODE: Readonly<
  Record<TransportMode, readonly TransportDetailField[]>
> = {
  flight: [
    'carrier',
    'number',
    'from_name',
    'to_name',
    'from_code',
    'to_code',
    'terminal',
    'gate',
    'seat',
    'travel_class',
  ],
  train: [
    'carrier',
    'number',
    'from_name',
    'to_name',
    'from_code',
    'to_code',
    'platform',
    'coach',
    'seat',
    'travel_class',
  ],
  bus: ['carrier', 'number', 'from_name', 'to_name', 'seat'],
  ferry: ['carrier', 'from_name', 'to_name', 'seat', 'travel_class'],
  car: ['carrier', 'from_name', 'to_name'],
  other: ['carrier', 'from_name', 'to_name', 'seat'],
};

const detailShape = {
  carrier: CarrierField,
  number: ShortField,
  from_name: NameField,
  to_name: NameField,
  from_code: CodeField,
  to_code: CodeField,
  terminal: ShortField,
  gate: ShortField,
  platform: ShortField,
  coach: ShortField,
  seat: ShortField,
  travel_class: ShortField,
} as const;

// `id` is the item id and travels as the mutation's entityId, not in the patch. trip_id is
// required (scope + cross-trip check) and immutable.
export const TransportCreatePatch = z.strictObject({
  trip_id: z.uuid(),
  mode: TransportMode,
  carrier: detailShape.carrier.nullable().default(null),
  number: detailShape.number.nullable().default(null),
  from_name: detailShape.from_name.nullable().default(null),
  to_name: detailShape.to_name.nullable().default(null),
  from_code: detailShape.from_code.nullable().default(null),
  to_code: detailShape.to_code.nullable().default(null),
  terminal: detailShape.terminal.nullable().default(null),
  gate: detailShape.gate.nullable().default(null),
  platform: detailShape.platform.nullable().default(null),
  coach: detailShape.coach.nullable().default(null),
  seat: detailShape.seat.nullable().default(null),
  travel_class: detailShape.travel_class.nullable().default(null),
});
export type TransportCreatePatch = z.infer<typeof TransportCreatePatch>;

export const TransportUpdatePatch = z.strictObject({
  mode: TransportMode.optional(),
  carrier: detailShape.carrier.nullable().optional(),
  number: detailShape.number.nullable().optional(),
  from_name: detailShape.from_name.nullable().optional(),
  to_name: detailShape.to_name.nullable().optional(),
  from_code: detailShape.from_code.nullable().optional(),
  to_code: detailShape.to_code.nullable().optional(),
  terminal: detailShape.terminal.nullable().optional(),
  gate: detailShape.gate.nullable().optional(),
  platform: detailShape.platform.nullable().optional(),
  coach: detailShape.coach.nullable().optional(),
  seat: detailShape.seat.nullable().optional(),
  travel_class: detailShape.travel_class.nullable().optional(),
});
export type TransportUpdatePatch = z.infer<typeof TransportUpdatePatch>;

export const TransportWire = z.object({
  id: z.string(),
  trip_id: z.string(),
  mode: TransportMode,
  carrier: z.string().nullable(),
  number: z.string().nullable(),
  from_name: z.string().nullable(),
  to_name: z.string().nullable(),
  from_code: z.string().nullable(),
  to_code: z.string().nullable(),
  terminal: z.string().nullable(),
  gate: z.string().nullable(),
  platform: z.string().nullable(),
  coach: z.string().nullable(),
  seat: z.string().nullable(),
  travel_class: z.string().nullable(),
  version: z.number().int(),
  server_seq: z.number().int(),
  created_at: z.string(),
  updated_at: z.string(),
  deleted_at: z.string().nullable(),
});
export type TransportWire = z.infer<typeof TransportWire>;
