import { z } from 'zod';

// ADR 0017. Plain-text notes with an exclusive arc of target columns: at most one of day_id,
// item_id, stay_id is set; all null = a trip-level note. A note on a transport leg is a note on
// the transport's item (item_id). Targets are immutable after create; the only server-side change
// is re-targeting to the trip (day_id -> null) when its day is removed (ADR 0017 part 3).

export const NOTE_BODY_MAX = 10_000;

const BodyField = z.string().min(1).max(NOTE_BODY_MAX);

export interface NoteTargets {
  day_id: string | null;
  item_id: string | null;
  stay_id: string | null;
}

/** "At most one target" (the DB CHECK `num_nonnulls(day_id, item_id, stay_id) <= 1`). */
export function noteTargetIssue(t: NoteTargets): string | null {
  const set = [t.day_id, t.item_id, t.stay_id].filter((v) => v !== null).length;
  return set <= 1 ? null : 'a note can target at most one of day_id, item_id, stay_id';
}

export const NoteCreatePatch = z
  .strictObject({
    trip_id: z.uuid(),
    day_id: z.uuid().nullable().default(null),
    item_id: z.uuid().nullable().default(null),
    stay_id: z.uuid().nullable().default(null),
    body: BodyField,
    pinned: z.boolean().default(false),
  })
  .superRefine((v, ctx) => {
    const issue = noteTargetIssue(v);
    if (issue) ctx.addIssue({ code: 'custom', message: issue, path: ['day_id'] });
  });
export type NoteCreatePatch = z.infer<typeof NoteCreatePatch>;

// Targets are not editable.
export const NoteUpdatePatch = z.strictObject({
  body: BodyField.optional(),
  pinned: z.boolean().optional(),
});
export type NoteUpdatePatch = z.infer<typeof NoteUpdatePatch>;

export const NoteWire = z.object({
  id: z.string(),
  trip_id: z.string(),
  day_id: z.string().nullable(),
  item_id: z.string().nullable(),
  stay_id: z.string().nullable(),
  body: z.string(),
  pinned: z.boolean(),
  version: z.number().int(),
  server_seq: z.number().int(),
  created_at: z.string(),
  updated_at: z.string(),
  deleted_at: z.string().nullable(),
});
export type NoteWire = z.infer<typeof NoteWire>;
