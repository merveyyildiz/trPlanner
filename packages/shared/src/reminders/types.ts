import type { ReminderAnchor } from '../contracts/reminders.js';

// Structural inputs for the pure reminder functions. They are deliberately narrow: only the fields
// the computation and the notification text need. Booking refs, seats, costs and note text are not
// in these types, so the lock-screen content (ADR 0022) cannot leak them by construction. Wire rows
// from the device or the API satisfy these interfaces as they are.

export interface ReminderLike {
  id: string;
  trip_id: string;
  item_id: string | null;
  stay_id: string | null;
  anchor: ReminderAnchor;
  offset_minutes: number;
  enabled: boolean;
}

export interface ReminderItemLike {
  id: string;
  kind: string;
  /** NULL = an idea (not on any day): its reminders stay but do not ring. */
  day_id: string | null;
  title: string;
  start_local: string | null;
  start_tz: string | null;
  location_text: string | null;
}

export interface ReminderTransportLike {
  mode: string;
  number: string | null;
  from_name: string | null;
  to_name: string | null;
  from_code: string | null;
  to_code: string | null;
  terminal: string | null;
  gate: string | null;
  platform: string | null;
}

export interface ReminderStayLike {
  id: string;
  name: string;
  address: string | null;
  timezone: string;
  check_in_date: string;
  check_in_time: string | null;
  check_out_date: string;
  check_out_time: string | null;
}

/** One reminder with the already-live target it points at (the caller drops deleted rows). */
export type ReminderSource =
  | {
      reminder: ReminderLike;
      item: ReminderItemLike;
      transport: ReminderTransportLike | null;
    }
  | { reminder: ReminderLike; stay: ReminderStayLike };

export interface ReminderContent {
  title: string;
  body: string;
}
