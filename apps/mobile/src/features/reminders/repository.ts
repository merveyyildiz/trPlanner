import type { SQLiteDatabase } from 'expo-sqlite';
import {
  type ReminderAnchor,
  type ReminderSource,
  type ReminderTransportLike,
} from '@trplanner/shared';

import { SYNC_COLUMNS, upsertSql, valuesOf } from '@/features/data/sql';

import { reminderTargetOf, type Reminder, type ReminderTarget } from './types';

export const REMINDER_COLUMNS = [
  'trip_id',
  'item_id',
  'stay_id',
  'anchor',
  'offset_minutes',
  'enabled',
  ...SYNC_COLUMNS,
] as const;

const UPSERT_REMINDER = upsertSql('reminders', REMINDER_COLUMNS);

type RawReminder = Omit<Reminder, 'enabled'> & { enabled: number };

function toReminder(raw: RawReminder): Reminder {
  return { ...raw, enabled: raw.enabled === 1 };
}

// What a reader may see of a reminder (ADR 0021 Part 5): the reminder is live, its item/stay is
// live and its trip is live. An item or stay delete queues NO reminder delete: the server cascades,
// and "keep the updated item" brings the reminders back with it.
const VISIBLE = `
  SELECT r.* FROM reminders r
   WHERE r.deleted_at IS NULL
     AND EXISTS (SELECT 1 FROM trips t WHERE t.id = r.trip_id AND t.deleted_at IS NULL)
     AND (r.item_id IS NULL
          OR EXISTS (SELECT 1 FROM itinerary_items i WHERE i.id = r.item_id AND i.deleted_at IS NULL))
     AND (r.stay_id IS NULL
          OR EXISTS (SELECT 1 FROM stays s WHERE s.id = r.stay_id AND s.deleted_at IS NULL))`;

// Presentation order only (fire-time order needs the event zone and is the UI's job).
const ORDER = 'ORDER BY anchor ASC, offset_minutes DESC, id ASC';

// ---- reads (visible reminders only) -------------------------------------------------------

export async function getRemindersForTarget(
  db: SQLiteDatabase,
  target: ReminderTarget,
): Promise<Reminder[]> {
  const column = target.kind === 'item' ? 'item_id' : 'stay_id';
  const id = target.kind === 'item' ? target.itemId : target.stayId;
  // `column` comes from the two literals above, never from input.
  const rows = await db.getAllAsync<RawReminder>(
    `SELECT * FROM (${VISIBLE}) WHERE ${column} = ? ${ORDER}`,
    id,
  );
  return rows.map(toReminder);
}

/** How many reminders the user sees on a target: the number the 5-per-target limit counts. */
export async function countVisibleRemindersForTarget(
  db: SQLiteDatabase,
  target: ReminderTarget,
): Promise<number> {
  const column = target.kind === 'item' ? 'item_id' : 'stay_id';
  const id = target.kind === 'item' ? target.itemId : target.stayId;
  const row = await db.getFirstAsync<{ count: number }>(
    `SELECT COUNT(*) AS count FROM (${VISIBLE}) WHERE ${column} = ?`,
    id,
  );
  return row?.count ?? 0;
}

/** One visible reminder, for its editor. Null once it is deleted (here or elsewhere) or its parent is. */
export async function getVisibleReminderById(
  db: SQLiteDatabase,
  id: string,
): Promise<Reminder | null> {
  const raw = await db.getFirstAsync<RawReminder>(`SELECT * FROM (${VISIBLE}) WHERE id = ?`, id);
  return raw === null ? null : toReminder(raw);
}

/** The reminder exactly as stored (live only), for operations. */
export async function getLiveReminder(db: SQLiteDatabase, id: string): Promise<Reminder | null> {
  const raw = await db.getFirstAsync<RawReminder>(
    'SELECT * FROM reminders WHERE id = ? AND deleted_at IS NULL',
    id,
  );
  return raw === null ? null : toReminder(raw);
}

/** The anchor of a reminder even if it was deleted since (a stale notification tap still needs it). */
export async function getReminderAnchor(
  db: SQLiteDatabase,
  id: string,
): Promise<ReminderAnchor | null> {
  const row = await db.getFirstAsync<{ anchor: ReminderAnchor }>(
    'SELECT anchor FROM reminders WHERE id = ?',
    id,
  );
  return row?.anchor ?? null;
}

// ---- notification sources ------------------------------------------------------------------

interface SourceRow {
  r_id: string;
  r_trip_id: string;
  item_id: string | null;
  stay_id: string | null;
  anchor: ReminderAnchor;
  offset_minutes: number;
  enabled: number;
  i_kind: string | null;
  i_day_id: string | null;
  i_title: string | null;
  i_start_local: string | null;
  i_start_tz: string | null;
  i_location_text: string | null;
  t_id: string | null;
  t_mode: string | null;
  t_number: string | null;
  t_from_name: string | null;
  t_to_name: string | null;
  t_from_code: string | null;
  t_to_code: string | null;
  t_terminal: string | null;
  t_gate: string | null;
  t_platform: string | null;
  s_name: string | null;
  s_address: string | null;
  s_timezone: string | null;
  s_check_in_date: string | null;
  s_check_in_time: string | null;
  s_check_out_date: string | null;
  s_check_out_time: string | null;
}

// One join over visible reminders + their live target + the transport detail + live trip. An item
// whose day is gone (pulled tombstone, or not yet pulled) counts as an idea, like the Fikirler read.
const SOURCES_SQL = `
  SELECT r.id AS r_id, r.trip_id AS r_trip_id, r.item_id, r.stay_id, r.anchor, r.offset_minutes,
         r.enabled,
         i.kind AS i_kind,
         CASE WHEN EXISTS (SELECT 1 FROM trip_days d WHERE d.id = i.day_id AND d.deleted_at IS NULL)
              THEN i.day_id END AS i_day_id,
         i.title AS i_title, i.start_local AS i_start_local, i.start_tz AS i_start_tz,
         i.location_text AS i_location_text,
         t.id AS t_id, t.mode AS t_mode, t.number AS t_number, t.from_name AS t_from_name,
         t.to_name AS t_to_name, t.from_code AS t_from_code, t.to_code AS t_to_code,
         t.terminal AS t_terminal, t.gate AS t_gate, t.platform AS t_platform,
         s.name AS s_name, s.address AS s_address, s.timezone AS s_timezone,
         s.check_in_date AS s_check_in_date, s.check_in_time AS s_check_in_time,
         s.check_out_date AS s_check_out_date, s.check_out_time AS s_check_out_time
    FROM reminders r
    JOIN trips tr ON tr.id = r.trip_id AND tr.deleted_at IS NULL
    LEFT JOIN itinerary_items i ON i.id = r.item_id AND i.deleted_at IS NULL
    LEFT JOIN transport t ON t.id = i.id AND t.deleted_at IS NULL
    LEFT JOIN stays s ON s.id = r.stay_id AND s.deleted_at IS NULL
   WHERE r.deleted_at IS NULL
     AND ((r.item_id IS NOT NULL AND i.id IS NOT NULL) OR (r.stay_id IS NOT NULL AND s.id IS NOT NULL))`;

function toSource(row: SourceRow): ReminderSource | null {
  const reminder = {
    id: row.r_id,
    trip_id: row.r_trip_id,
    item_id: row.item_id,
    stay_id: row.stay_id,
    anchor: row.anchor,
    offset_minutes: row.offset_minutes,
    enabled: row.enabled === 1,
  };
  if (row.item_id !== null && row.i_kind !== null && row.i_title !== null) {
    const transport: ReminderTransportLike | null =
      row.t_id === null || row.t_mode === null
        ? null
        : {
            mode: row.t_mode,
            number: row.t_number,
            from_name: row.t_from_name,
            to_name: row.t_to_name,
            from_code: row.t_from_code,
            to_code: row.t_to_code,
            terminal: row.t_terminal,
            gate: row.t_gate,
            platform: row.t_platform,
          };
    return {
      reminder,
      item: {
        id: row.item_id,
        kind: row.i_kind,
        day_id: row.i_day_id,
        title: row.i_title,
        start_local: row.i_start_local,
        start_tz: row.i_start_tz,
        location_text: row.i_location_text,
      },
      transport,
    };
  }
  if (
    row.stay_id !== null &&
    row.s_name !== null &&
    row.s_timezone !== null &&
    row.s_check_in_date !== null &&
    row.s_check_out_date !== null
  ) {
    return {
      reminder,
      stay: {
        id: row.stay_id,
        name: row.s_name,
        address: row.s_address,
        timezone: row.s_timezone,
        check_in_date: row.s_check_in_date,
        check_in_time: row.s_check_in_time,
        check_out_date: row.s_check_out_date,
        check_out_time: row.s_check_out_time,
      },
    };
  }
  return null;
}

/** Every visible reminder with its target: the input of `computeDesiredNotifications`. */
export async function getReminderSources(db: SQLiteDatabase): Promise<ReminderSource[]> {
  const rows = await db.getAllAsync<SourceRow>(`${SOURCES_SQL} ORDER BY r.id ASC`);
  return rows.flatMap((row) => {
    const source = toSource(row);
    return source === null ? [] : [source];
  });
}

/**
 * The visible reminders that can show on one day's timeline: those of items on the day and those
 * of stays that check in or out on its date (the caller filters by anchor date).
 */
export async function getReminderSourcesForDay(
  db: SQLiteDatabase,
  dayId: string,
): Promise<{ date: string; sources: ReminderSource[] } | null> {
  const day = await db.getFirstAsync<{ id: string; trip_id: string; date: string }>(
    'SELECT id, trip_id, date FROM trip_days WHERE id = ? AND deleted_at IS NULL',
    dayId,
  );
  if (day === null) return null;
  const rows = await db.getAllAsync<SourceRow>(
    `${SOURCES_SQL}
       AND r.trip_id = ?
       AND ((i.id IS NOT NULL AND i.day_id = ?)
            OR (s.id IS NOT NULL AND (s.check_in_date = ? OR s.check_out_date = ?)))
     ORDER BY r.id ASC`,
    day.trip_id,
    day.id,
    day.date,
    day.date,
  );
  return {
    date: day.date,
    sources: rows.flatMap((row) => {
      const source = toSource(row);
      return source === null ? [] : [source];
    }),
  };
}

// ---- writes (callers own the transaction) -------------------------------------------------

export async function upsertReminder(db: SQLiteDatabase, reminder: Reminder): Promise<void> {
  await db.runAsync(
    UPSERT_REMINDER,
    valuesOf({ ...reminder, enabled: reminder.enabled ? 1 : 0 }, REMINDER_COLUMNS),
  );
}

export async function softDeleteReminder(
  db: SQLiteDatabase,
  id: string,
  now: string,
): Promise<void> {
  await db.runAsync(
    'UPDATE reminders SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL',
    now,
    now,
    id,
  );
}

export { reminderTargetOf };
