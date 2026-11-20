import { randomUUID } from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';
import { ItineraryItemCreatePatch, itemCostIssue, itemTimingIssue } from '@trplanner/shared';

import { ITEM_COLUMNS } from '@/features/itinerary/repository';
import { upsertSql, valuesOf } from '@/features/data/sql';
import { addToOutbox } from '@/features/trips/outbox-repository';

// SQLite V4 step (ADR 0012, Part 2): Phase 3's local-only `items` rows become `itinerary_items`
// rows and are queued for sync, so nothing the user typed is lost. Runs inside the migration
// transaction; the caller drops `items` afterwards.

interface LegacyItemRow {
  id: string;
  trip_id: string;
  day_id: string | null;
  kind: string;
  title: string;
  description: string | null;
  start_time: string | null;
  end_time: string | null;
  duration_minutes: number | null;
  cost_amount: number | null;
  cost_currency: string | null;
  location_name: string | null;
  sort_key: string;
  created_at: string;
  updated_at: string;
  day_date: string | null;
  day_timezone: string | null;
  day_deleted_at: string | null;
}

// Calendar-date arithmetic only (no timezone involved), so plain UTC date math is exact.
function nextDay(date: string): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;
const CURRENCY = /^[A-Z]{3}$/;
const INSERT_ITEM = upsertSql('itinerary_items', ITEM_COLUMNS);

function noteLines(description: string | null, notes: string[]): string | null {
  const parts = [description?.trim() ?? '', ...notes].filter((part) => part.length > 0);
  return parts.length === 0 ? null : parts.join('\n').slice(0, 5000);
}

type Timing = {
  start_local: string | null;
  start_tz: string | null;
  end_local: string | null;
  end_tz: string | null;
};

/** Times from the old HH:mm strings; anything that does not fit is returned as a text note. */
function mapTimes(row: LegacyItemRow): { timing: Timing; notes: string[] } {
  const none: Timing = { start_local: null, start_tz: null, end_local: null, end_tz: null };
  const raw = [row.start_time, row.end_time].filter(
    (value): value is string => value !== null && value.trim().length > 0,
  );
  const asNotes = (): { timing: Timing; notes: string[] } => ({
    timing: none,
    notes: raw.map((value) => `Saat: ${value.trim()}`),
  });

  const start = row.start_time?.trim() ?? '';
  const end = row.end_time?.trim() ?? '';
  if (start.length === 0 && end.length === 0) {
    return { timing: none, notes: [] };
  }
  if (row.day_date === null || row.day_timezone === null || !HH_MM.test(start)) {
    return asNotes();
  }
  const timing: Timing = {
    start_local: `${row.day_date}T${start}`,
    start_tz: row.day_timezone,
    end_local: null,
    end_tz: null,
  };
  if (end.length > 0) {
    if (!HH_MM.test(end)) {
      return asNotes();
    }
    // An end earlier than the start can only mean it is on the next calendar day.
    const endDate = end < start ? nextDay(row.day_date) : row.day_date;
    timing.end_local = `${endDate}T${end}`;
    timing.end_tz = row.day_timezone;
  }
  return itemTimingIssue(timing) === null ? { timing, notes: [] } : asNotes();
}

function buildPatch(row: LegacyItemRow): ItineraryItemCreatePatch | null {
  const { timing, notes } = mapTimes(row);
  const costOk =
    row.cost_amount !== null &&
    row.cost_amount >= 0 &&
    row.cost_currency !== null &&
    CURRENCY.test(row.cost_currency);
  const durationOk =
    row.duration_minutes !== null && row.duration_minutes >= 1 && row.duration_minutes <= 10080;
  const title = row.title.trim().length > 0 ? row.title.trim() : 'Adsız';
  // Anything that does not fit the new schema is kept as a note so no user text is lost.
  if (title.length > 200) notes.push(`Başlık: ${title}`);
  if (row.location_name !== null && row.location_name.length > 500) {
    notes.push(`Konum: ${row.location_name}`);
  }
  if (!costOk && (row.cost_amount !== null || row.cost_currency !== null)) {
    notes.push(`Maliyet: ${row.cost_amount ?? ''} ${row.cost_currency ?? ''}`.trim());
  }
  if (!durationOk && row.duration_minutes !== null) notes.push(`Süre: ${row.duration_minutes} dk`);
  const candidate = {
    trip_id: row.trip_id,
    day_id: row.day_deleted_at === null ? row.day_id : null,
    kind: row.kind === 'stay' ? 'stay_event' : row.kind,
    title: title.slice(0, 200),
    description: noteLines(row.description, notes),
    ...timing,
    duration_minutes: durationOk ? row.duration_minutes : null,
    location_text: row.location_name === null ? null : row.location_name.slice(0, 500),
    cost_minor: costOk ? row.cost_amount : null,
    cost_currency: costOk ? row.cost_currency : null,
    booking_ref: null,
    booking_url: null,
    sort_key: row.sort_key,
  };
  const parsed = ItineraryItemCreatePatch.safeParse(candidate);
  if (parsed.success && itemCostIssue(parsed.data) === null) {
    return parsed.data;
  }
  // Last resort: keep the title and drop optional structure rather than lose the row.
  const structured = [
    timing.start_local === null ? null : `Başlangıç: ${timing.start_local}`,
    timing.end_local === null ? null : `Bitiş: ${timing.end_local}`,
    candidate.location_text === null ? null : `Konum: ${candidate.location_text}`,
    candidate.cost_minor === null
      ? null
      : `Maliyet: ${candidate.cost_minor} ${candidate.cost_currency}`,
    candidate.duration_minutes === null ? null : `Süre: ${candidate.duration_minutes} dk`,
  ].filter((line): line is string => line !== null);
  const minimal = ItineraryItemCreatePatch.safeParse({
    trip_id: row.trip_id,
    day_id: candidate.day_id,
    kind: candidate.kind,
    title: candidate.title,
    description: noteLines(candidate.description, structured),
    sort_key: row.sort_key,
  });
  return minimal.success ? minimal.data : null;
}

export async function migrateLegacyItems(db: SQLiteDatabase): Promise<void> {
  const rows = await db.getAllAsync<LegacyItemRow>(
    `SELECT i.id, i.trip_id, i.day_id, i.kind, i.title, i.description, i.start_time, i.end_time,
            i.duration_minutes, i.cost_amount, i.cost_currency, i.location_name, i.sort_key,
            i.created_at, i.updated_at,
            d.date AS day_date, d.timezone AS day_timezone, d.deleted_at AS day_deleted_at
     FROM items i
     JOIN trips t ON t.id = i.trip_id AND t.deleted_at IS NULL
     LEFT JOIN trip_days d ON d.id = i.day_id
     WHERE i.deleted_at IS NULL
     ORDER BY i.created_at, i.id`,
  );

  for (const row of rows) {
    const patch = buildPatch(row);
    if (patch === null) {
      continue;
    }
    await db.runAsync(
      INSERT_ITEM,
      valuesOf(
        {
          id: row.id,
          ...patch,
          version: 0,
          server_seq: 0,
          created_at: row.created_at,
          updated_at: row.updated_at,
          deleted_at: null,
        },
        ITEM_COLUMNS,
      ),
    );
    await addToOutbox(db, {
      id: randomUUID(),
      mutation_id: randomUUID(),
      entity: 'itinerary_items',
      entity_id: row.id,
      op: 'create',
      patch: JSON.stringify(patch),
      base_version: 0,
      base_snapshot: '{}',
      created_at: row.created_at,
    });
  }
}
