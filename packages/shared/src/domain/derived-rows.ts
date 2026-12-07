import type { IanaZone, IsoDate, LocalDateTime } from '../branded-types.js';
import { addDays, toInstant } from '../time/conversions.js';
import { dayDelta, startMs, type ItemTimes } from './itinerary.js';

// ADR 0018 part 4. Derived rows are computed while a day renders and are NEVER stored or synced:
// the arrival of a flight on its arrival day, a stay's check-in / check-out, and the "staying at"
// band on the days in between. Placement never rewrites a stored sort_key (AGENTS rule 2).

const toMs = (local: string, tz: string): number =>
  Date.parse(toInstant(local as LocalDateTime, tz as IanaZone).instant);

/** What the merge step needs from any derived row. */
export interface DerivedPlacement {
  rowId: string;
  /** Instant in epoch ms, or null when the source has no time. */
  instantMs: number | null;
  /** Where an untimed derived row goes: check-out first, check-in last. */
  untimedAt: 'start' | 'end';
}

// ---- transport arrival -----------------------------------------------------------------

export interface ArrivalItem extends ItemTimes {
  id: string;
}

/** The transport fields a derived arrival row displays. */
export interface ArrivalTransport {
  id: string;
  mode: string;
  carrier: string | null;
  number: string | null;
  from_name: string | null;
  to_name: string | null;
  from_code: string | null;
  to_code: string | null;
}

export interface ArrivalRow extends DerivedPlacement {
  kind: 'arrival';
  itemId: string;
  /** Arrival LOCAL date: the trip day this row appears on (later for +N, earlier for -1). */
  date: IsoDate;
  departureDate: IsoDate;
  /** Arrival date minus departure date: -1, 1, 2... Never 0 (then there is no derived row). */
  dayOffset: number;
  arrivalLocal: LocalDateTime;
  arrivalTz: IanaZone;
  departureLocal: LocalDateTime;
  departureTz: IanaZone;
  /** Real elapsed minutes between the two instants, across zones and DST. */
  durationMinutes: number;
  /** Arrival wall clock is earlier than the departure wall clock (westbound); valid, informational. */
  arrivesBeforeDepartureLocally: boolean;
  transport: ArrivalTransport | null;
}

/**
 * The derived arrival row of a transport item, or null when it needs none: no departure, no
 * arrival, or the arrival falls on the departure's local date. Whether a trip day exists for
 * `date` is the caller's business (outside the trip range the row is simply not shown).
 */
export function arrivalRowFor(
  item: ArrivalItem,
  transport: ArrivalTransport | null,
): ArrivalRow | null {
  if (
    item.start_local === null ||
    item.start_tz === null ||
    item.end_local === null ||
    item.end_tz === null
  ) {
    return null;
  }
  const departureDate = item.start_local.slice(0, 10) as IsoDate;
  const date = item.end_local.slice(0, 10) as IsoDate;
  const dayOffset = dayDelta(departureDate, date);
  if (dayOffset === 0) return null;
  const departureMs = toMs(item.start_local, item.start_tz);
  const arrivalMs = toMs(item.end_local, item.end_tz);
  return {
    kind: 'arrival',
    rowId: `arrival:${item.id}`,
    itemId: item.id,
    instantMs: arrivalMs,
    untimedAt: 'end',
    date,
    departureDate,
    dayOffset,
    arrivalLocal: item.end_local as LocalDateTime,
    arrivalTz: item.end_tz as IanaZone,
    departureLocal: item.start_local as LocalDateTime,
    departureTz: item.start_tz as IanaZone,
    // Instants (not durationMinutes) so a DST gap/overlap resolves exactly as toInstant does.
    durationMinutes: Math.round((arrivalMs - departureMs) / 60_000),
    arrivesBeforeDepartureLocally: item.end_local < item.start_local,
    transport,
  };
}

// ---- stays -----------------------------------------------------------------------------

export interface StayLike {
  id: string;
  name: string;
  timezone: string;
  check_in_date: string;
  check_in_time: string | null;
  check_out_date: string;
  check_out_time: string | null;
  deleted_at?: string | null;
}

export interface StayRow extends DerivedPlacement {
  kind: 'check_in' | 'check_out';
  stayId: string;
  name: string;
  date: IsoDate;
  /** `HH:mm` in the stay's zone, or null when the time is unknown. */
  time: string | null;
  tz: IanaZone;
}

/** "Staying at" context for a day strictly between check-in and check-out (not a timeline row). */
export interface StayBand {
  kind: 'staying';
  stayId: string;
  name: string;
  /** Tonight's night number, 1-based (check-in day is night 1, so the first band day shows 2). */
  night: number;
  nights: number;
}

export interface DayStayRows {
  rows: StayRow[];
  bands: StayBand[];
}

/** Number of nights of a stay (check-out date minus check-in date). */
export function stayNights(stay: Pick<StayLike, 'check_in_date' | 'check_out_date'>): number {
  return dayDelta(stay.check_in_date, stay.check_out_date);
}

function stayRow(stay: StayLike, kind: StayRow['kind']): StayRow {
  const isIn = kind === 'check_in';
  const date = (isIn ? stay.check_in_date : stay.check_out_date) as IsoDate;
  const time = isIn ? stay.check_in_time : stay.check_out_time;
  return {
    kind,
    rowId: `${kind}:${stay.id}`,
    stayId: stay.id,
    name: stay.name,
    date,
    time,
    tz: stay.timezone as IanaZone,
    instantMs: time === null ? null : toMs(`${date}T${time}`, stay.timezone),
    untimedAt: isIn ? 'end' : 'start',
  };
}

/**
 * What the stays contribute to one calendar day: a check-in row on the check-in date, a check-out
 * row on the check-out date and a "staying at" band on every date strictly between. A 4-night stay
 * touches 5 days: 2 rows + 3 bands, nothing stored. Tombstoned stays are ignored. Check-outs come
 * before check-ins in the returned rows; position on the timeline is decided by mergeDerivedRows.
 */
export function stayRowsForDay(stays: readonly StayLike[], day: IsoDate): DayStayRows {
  const live = stays.filter((s) => (s.deleted_at ?? null) === null);
  const rows = [
    ...live.filter((s) => s.check_out_date === day).map((s) => stayRow(s, 'check_out')),
    ...live.filter((s) => s.check_in_date === day).map((s) => stayRow(s, 'check_in')),
  ];
  const bands = live
    .filter((s) => s.check_in_date < day && day < s.check_out_date)
    .map((s): StayBand => ({
      kind: 'staying',
      stayId: s.id,
      name: s.name,
      night: dayDelta(s.check_in_date, day) + 1,
      nights: stayNights(s),
    }));
  return { rows, bands };
}

export interface NightRun {
  /** First uncovered night (the date the night starts on). */
  from: IsoDate;
  /** Last uncovered night of the run, inclusive. */
  to: IsoDate;
}

/**
 * Runs of consecutive nights in a trip with no stay. The night of date D is the night from D to
 * D+1, so a trip from `startDate` to `endDate` has nights `startDate .. endDate - 1` (the last
 * day has no night). A night is covered by a stay when check-in <= D < check-out.
 */
export function nightsWithoutStay(
  stays: readonly StayLike[],
  startDate: IsoDate,
  endDate: IsoDate,
): NightRun[] {
  const live = stays.filter((s) => (s.deleted_at ?? null) === null);
  const runs: NightRun[] = [];
  let open: NightRun | null = null;
  for (let d = startDate; d < endDate; d = addDays(d, 1)) {
    const covered = live.some((s) => s.check_in_date <= d && d < s.check_out_date);
    if (covered) {
      open = null;
    } else if (open) {
      open.to = d;
    } else {
      open = { from: d, to: d };
      runs.push(open);
    }
  }
  return runs;
}

// ---- merging ---------------------------------------------------------------------------

export type MergedRow<T, D> = { kind: 'stored'; item: T } | { kind: 'derived'; row: D };

/**
 * Interleave derived rows with a day's stored items WITHOUT changing the stored order. A timed
 * derived row goes after the last timed stored item whose start is not later than its instant
 * (the placementKeyForTimed rule); if every timed item starts later it goes right before the first
 * of them, and with no timed items at the end. An untimed derived row goes first (check-out) or
 * last (check-in). Several derived rows in one slot are ordered by instant, then by rowId.
 */
export function mergeDerivedRows<T extends ItemTimes, D extends DerivedPlacement>(
  storedItems: readonly T[],
  derived: readonly D[],
): Array<MergedRow<T, D>> {
  const starts = storedItems.map((item) => startMs(item));

  const slotFor = (row: D): { index: number; rank: number } => {
    if (row.instantMs === null) {
      return row.untimedAt === 'start'
        ? { index: 0, rank: 0 }
        : { index: storedItems.length, rank: 2 };
    }
    let after = -1;
    let firstTimed = -1;
    starts.forEach((s, i) => {
      if (s === null) return;
      if (firstTimed === -1) firstTimed = i;
      if (s <= (row.instantMs as number)) after = i;
    });
    if (after >= 0) return { index: after + 1, rank: 1 };
    if (firstTimed >= 0) return { index: firstTimed, rank: 1 };
    return { index: storedItems.length, rank: 1 };
  };

  const placed = derived
    .map((row) => ({ row, ...slotFor(row) }))
    .sort(
      (a, b) =>
        a.index - b.index ||
        a.rank - b.rank ||
        (a.row.instantMs ?? 0) - (b.row.instantMs ?? 0) ||
        a.row.rowId.localeCompare(b.row.rowId),
    );

  const out: Array<MergedRow<T, D>> = [];
  let next = 0;
  for (let i = 0; i <= storedItems.length; i += 1) {
    while (next < placed.length && (placed[next] as { index: number }).index === i) {
      out.push({ kind: 'derived', row: (placed[next] as { row: D }).row });
      next += 1;
    }
    const item = storedItems[i];
    if (item !== undefined) out.push({ kind: 'stored', item });
  }
  return out;
}
