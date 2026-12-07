import type { IanaZone, IsoDate, IsoInstant, LocalDateTime } from '../branded-types.js';
import { addDays, fromInstant, toInstant } from '../time/conversions.js';
import { sortKeyAfter, sortKeyBetween } from './sort-key.js';

// Pure itinerary helpers (ADR 0012). Everything compares INSTANTS, never wall-clock strings,
// because two items on one day can be in different zones (AGENTS rule 5).

export interface ItemTimes {
  start_local: string | null;
  start_tz: string | null;
  end_local: string | null;
  end_tz: string | null;
}

/** The fields the timeline helpers read; rows from the wire or SQLite fit structurally. */
export interface TimelineItem extends ItemTimes {
  id: string;
  sort_key: string;
  duration_minutes: number | null;
}

const MS_PER_MINUTE = 60_000;

// ---- instants --------------------------------------------------------------------------

function toMs(local: string, tz: string): number {
  return Date.parse(toInstant(local as LocalDateTime, tz as IanaZone).instant);
}

/** Start instant in epoch ms, or null for an untimed item (no start). */
export function startMs(item: ItemTimes): number | null {
  return item.start_local !== null && item.start_tz !== null
    ? toMs(item.start_local, item.start_tz)
    : null;
}

/**
 * When the item ends, as an instant: the explicit end wins, else start + duration, else null.
 * (End and duration may both be stored; end wins - travel-domain rule.)
 */
export function effectiveEnd(
  item: ItemTimes & { duration_minutes: number | null },
): IsoInstant | null {
  const ms = effectiveEndMs(item);
  return ms === null ? null : (new Date(ms).toISOString() as IsoInstant);
}

function effectiveEndMs(item: ItemTimes & { duration_minutes: number | null }): number | null {
  const start = startMs(item);
  if (start === null) return null;
  if (item.end_local !== null && item.end_tz !== null) return toMs(item.end_local, item.end_tz);
  if (item.duration_minutes !== null) return start + item.duration_minutes * MS_PER_MINUTE;
  return null;
}

// ---- moving between days ---------------------------------------------------------------

export interface MoveTarget {
  date: IsoDate;
  timezone: IanaZone;
}

export interface MovedTimes extends ItemTimes {
  /** True when a wall-clock time fell into a DST gap and was moved forward (ADR 0004). */
  dstAdjusted: boolean;
}

/** Whole calendar days from `from` to `to` (both `YYYY-MM-DD`); negative when `to` is earlier. */
export function dayDelta(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number) as [number, number, number];
  const [ty, tm, td] = to.split('-').map(Number) as [number, number, number];
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000);
}

// A nonexistent local time (spring-forward gap) resolves forward; an ambiguous one (fall-back
// overlap) resolves to the earlier occurrence. toInstant implements both; we normalise through it
// so the stored wall-clock time always exists in its zone.
function normalise(local: string, tz: string): { local: string; adjusted: boolean } {
  const { instant, wasAdjusted } = toInstant(local as LocalDateTime, tz as IanaZone);
  return {
    local: wasAdjusted ? fromInstant(instant, tz as IanaZone) : local,
    adjusted: wasAdjusted,
  };
}

/**
 * Times after moving an item to another day (rules 3a-3c).
 *
 * - `target === null` (move to ideas): times are kept untouched (3c).
 * - Otherwise HH:mm is preserved and the date part becomes `target.date`; the end shifts by the same
 *   day delta so a span crossing midnight stays intact (3a).
 * - A zone follows the day only if it equalled `sourceTz` (3b). `sourceTz` is the source day's
 *   zone; for an item coming from ideas pass the trip's primary timezone (3c); `null` = unknown,
 *   zones are kept.
 * - Untimed items return unchanged.
 */
export function moveItemTimes(
  item: ItemTimes,
  sourceTz: string | null,
  target: MoveTarget | null,
): MovedTimes {
  const unchanged: MovedTimes = {
    start_local: item.start_local,
    start_tz: item.start_tz,
    end_local: item.end_local,
    end_tz: item.end_tz,
    dstAdjusted: false,
  };
  if (target === null || item.start_local === null || item.start_tz === null) return unchanged;

  const delta = dayDelta(item.start_local.slice(0, 10), target.date);
  const follow = (tz: string): string =>
    sourceTz !== null && tz === sourceTz ? target.timezone : tz;

  const startTz = follow(item.start_tz);
  const start = normalise(`${target.date}T${item.start_local.slice(11, 16)}`, startTz);

  if (item.end_local === null || item.end_tz === null) {
    return {
      ...unchanged,
      start_local: start.local,
      start_tz: startTz,
      dstAdjusted: start.adjusted,
    };
  }
  const endDate = addDays(item.end_local.slice(0, 10) as IsoDate, delta);
  const endTz = follow(item.end_tz);
  const end = normalise(`${endDate}T${item.end_local.slice(11, 16)}`, endTz);
  return {
    start_local: start.local,
    start_tz: startTz,
    end_local: end.local,
    end_tz: endTz,
    dstAdjusted: start.adjusted || end.adjusted,
  };
}

// ---- placement and markers -------------------------------------------------------------

/**
 * sort_key for a new or newly timed item (F1 step 3): right after the last timed item whose start
 * is not later than `start`. If every timed item starts later, right before the first of them; with
 * no timed items it goes to the end. `items` is the day's other items in sort_key order. Only the
 * returned key is new; no other item is ever rewritten (AGENTS rule 2).
 */
export function placementKeyForTimed(
  items: readonly TimelineItem[],
  start: { local: string; tz: string },
): string {
  const at = toMs(start.local, start.tz);
  let after = -1;
  let firstTimed = -1;
  items.forEach((item, index) => {
    const s = startMs(item);
    if (s === null) return;
    if (firstTimed === -1) firstTimed = index;
    if (s <= at) after = index;
  });

  // Use the nearest *distinct* neighbour key as the bound so equal sort_keys never collapse the gap.
  if (after >= 0) {
    const lower = items[after]?.sort_key ?? null;
    const upper = items.slice(after + 1).find((i) => lower === null || i.sort_key > lower);
    return sortKeyBetween(lower, upper?.sort_key ?? null);
  }
  if (firstTimed >= 0) {
    const upper = items[firstTimed]?.sort_key ?? null;
    const lower = items
      .slice(0, firstTimed)
      .reverse()
      .find((i) => upper === null || i.sort_key < upper);
    return sortKeyBetween(lower?.sort_key ?? null, upper);
  }
  return sortKeyAfter(items.at(-1)?.sort_key ?? null);
}

export interface Gap {
  beforeId: string;
  afterId: string;
  minutes: number;
}

/**
 * Free time between two list-adjacent timed items (no untimed row between them), measured from the
 * earlier item's effective end to the next start. Only gaps >= `minMinutes` (default 30) count. An
 * item with no end and no duration has no known end, so no gap is reported after it.
 */
export function findGaps(items: readonly TimelineItem[], minMinutes = 30): Gap[] {
  const gaps: Gap[] = [];
  for (let i = 0; i + 1 < items.length; i += 1) {
    const a = items[i];
    const b = items[i + 1];
    if (!a || !b) continue;
    const bStart = startMs(b);
    const aEnd = effectiveEndMs(a);
    if (bStart === null || aEnd === null) continue;
    const minutes = Math.round((bStart - aEnd) / MS_PER_MINUTE);
    if (minutes >= minMinutes) gaps.push({ beforeId: a.id, afterId: b.id, minutes });
  }
  return gaps;
}

/** Pairs of timed items whose [start, effectiveEnd) intervals intersect. Items without a known end are skipped. */
export function findOverlaps(items: readonly TimelineItem[]): Array<{ aId: string; bId: string }> {
  const spans = items.flatMap((item) => {
    const start = startMs(item);
    const end = effectiveEndMs(item);
    return start !== null && end !== null ? [{ id: item.id, start, end }] : [];
  });
  const pairs: Array<{ aId: string; bId: string }> = [];
  for (let i = 0; i < spans.length; i += 1) {
    for (let j = i + 1; j < spans.length; j += 1) {
      const a = spans[i];
      const b = spans[j];
      if (a && b && a.start < b.end && b.start < a.end) pairs.push({ aId: a.id, bId: b.id });
    }
  }
  return pairs;
}

/**
 * Whether a timed item's start is earlier than the previous timed row's start or later than the
 * next timed row's start (instants). Untimed items are never out of order.
 */
export function isOutOfOrder(items: readonly TimelineItem[], itemId: string): boolean {
  const index = items.findIndex((item) => item.id === itemId);
  const own = index === -1 || !items[index] ? null : startMs(items[index]);
  if (own === null) return false;
  for (let i = index - 1; i >= 0; i -= 1) {
    const s = startMs(items[i] as TimelineItem);
    if (s !== null) {
      if (own < s) return true;
      break;
    }
  }
  for (let i = index + 1; i < items.length; i += 1) {
    const s = startMs(items[i] as TimelineItem);
    if (s !== null) return own > s;
  }
  return false;
}

// ---- money -----------------------------------------------------------------------------

// ISO 4217 minor-unit exponents that differ from 2. Static on purpose: Intl is not reliable on
// every Hermes build. Unlisted codes use 2.
const ZERO_DECIMAL = new Set([
  'BIF',
  'CLP',
  'DJF',
  'GNF',
  'ISK',
  'JPY',
  'KMF',
  'KRW',
  'PYG',
  'RWF',
  'UGX',
  'UYI',
  'VND',
  'VUV',
  'XAF',
  'XOF',
  'XPF',
]);
const THREE_DECIMAL = new Set(['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND']);

export function currencyFractionDigits(currency: string): number {
  const code = currency.toUpperCase();
  if (ZERO_DECIMAL.has(code)) return 0;
  if (THREE_DECIMAL.has(code)) return 3;
  return 2;
}

/**
 * Parse a user-typed amount ("12", "12.5", "12,50") into integer minor units, rounding half up
 * beyond the currency's digits. Returns null for negatives, garbage or unsafe magnitudes. Decimal
 * string arithmetic, never floats (AGENTS section 7).
 */
export function toMinorUnits(amount: string | number, currency: string): number | null {
  const digits = currencyFractionDigits(currency);
  const text = (typeof amount === 'number' ? amount.toFixed(digits + 2) : amount)
    .trim()
    .replace(',', '.');
  const match = /^(\d+)(?:\.(\d*))?$/.exec(text);
  if (!match) return null;
  const whole = match[1] as string;
  const fraction = (match[2] ?? '').padEnd(digits + 1, '0');
  let minor = BigInt(whole + fraction.slice(0, digits));
  if (Number(fraction.charAt(digits)) >= 5) minor += 1n;
  return minor <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(minor) : null;
}

/** Plain decimal string for display input, e.g. 1250 USD -> "12.50", 500 JPY -> "500". */
export function fromMinorUnits(minor: number, currency: string): string {
  const digits = currencyFractionDigits(currency);
  const sign = minor < 0 ? '-' : '';
  const padded = String(Math.abs(minor)).padStart(digits + 1, '0');
  if (digits === 0) return `${sign}${padded}`;
  return `${sign}${padded.slice(0, -digits)}.${padded.slice(-digits)}`;
}
