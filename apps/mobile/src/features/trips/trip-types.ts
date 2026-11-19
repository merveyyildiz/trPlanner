import { z } from 'zod';

// Local rows mirror the SQLite columns (snake_case) and the sync wire format. The schemas double
// as the validator for rows arriving from the server, so a malformed page fails loudly instead of
// writing garbage into the replica. user_id never reaches the device.

const SyncColumns = {
  id: z.string(),
  version: z.number().int(),
  server_seq: z.number().int(),
  created_at: z.string(),
  updated_at: z.string(),
  deleted_at: z.string().nullable(),
};

export const TripRowSchema = z.object({
  ...SyncColumns,
  name: z.string(),
  start_date: z.string().nullable(),
  end_date: z.string().nullable(),
  primary_timezone: z.string(),
  cover_url: z.string().nullable(),
});
export type Trip = z.infer<typeof TripRowSchema>;

export const DestinationRowSchema = z.object({
  ...SyncColumns,
  trip_id: z.string(),
  name: z.string(),
  country_code: z.string().nullable(),
  timezone: z.string(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  sort_key: z.string(),
});
export type Destination = z.infer<typeof DestinationRowSchema>;

export const TripDayRowSchema = z.object({
  ...SyncColumns,
  trip_id: z.string(),
  date: z.string(),
  timezone: z.string(),
  title: z.string().nullable(),
  destination_id: z.string().nullable(),
});
export type TripDay = z.infer<typeof TripDayRowSchema>;

export const ItemKindEnum = z.enum(['meal', 'transport', 'stay', 'place', 'activity', 'note']);
export type ItemKind = z.infer<typeof ItemKindEnum>;

export const ItemRowSchema = z.object({
  ...SyncColumns,
  trip_id: z.string(),
  day_id: z.string(),
  kind: ItemKindEnum,
  title: z.string(),
  description: z.string().nullable(),
  start_time: z.string().nullable(),
  end_time: z.string().nullable(),
  duration_minutes: z.number().int().nullable(),
  cost_amount: z.number().int().nullable(),
  cost_currency: z.string().nullable(),
  location_name: z.string().nullable(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  tags: z.string().nullable(),
  sort_key: z.string(),
});
export type Item = z.infer<typeof ItemRowSchema>;

export type OutboxOp = 'create' | 'update' | 'delete';

export interface OutboxEntry {
  id: string;
  mutation_id: string;
  entity: string;
  entity_id: string;
  op: OutboxOp;
  // JSON text; parsed by the sync engine when building the wire mutation.
  patch: string;
  base_version: number;
  base_snapshot: string;
  created_at: string;
  retry_count: number;
  last_error: string | null;
}

export type NewOutboxEntry = Omit<OutboxEntry, 'retry_count' | 'last_error'>;

export type ConflictType = 'field' | 'delete_vs_edit' | 'edit_vs_delete';

export type ConflictEntry = {
  id: string;
  entity: string;
  entity_id: string;
  conflict_type: ConflictType;
  field_name: string | null;
  my_value: string | null;
  their_value: string | null;
  base_value: string | null;
  created_at: string;
};

// Marker stored in outbox.last_error for entries the server answered with `conflict`.
// They stay queued (nothing is dropped) but are not re-pushed until Phase 4 resolves them.
export const CONFLICT_MARKER = 'conflict';
