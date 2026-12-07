import {
  effectiveEnd,
  findGaps,
  findOverlaps,
  isOutOfOrder,
  startMs,
  type IanaZone,
  type IsoInstant,
  type LocalDateTime,
} from '@trplanner/shared';
import { fromInstant, toInstant } from '@trplanner/shared/time';

import { cityOf, dateOf, formatDuration, KIND_LABEL, speakDuration, timeOf } from './item-format';
import type { ItineraryItem } from './types';

// Pure presentation model for the timeline. It only DECORATES rows in the order given (the
// user's sort_key order); it never reorders or sorts (AGENTS rule 2).

export interface RowView {
  /** `09:30`, or null for an untimed row. */
  timeLabel: string | null;
  /** `11:00`, `≈ 11:30` (derived from duration) or `01:30 +1`. */
  endLabel: string | null;
  durationLabel: string | null;
  durationSpoken: string | null;
  /** City of the item's own zone when it differs from the day's zone. */
  zoneNote: string | null;
  /** Title of the first item this one overlaps. */
  overlapWith: string | null;
  outOfOrder: boolean;
  /** Free minutes between the previous row and this one (>= 30), else null. */
  gapBeforeMinutes: number | null;
  /** Ideas only: the kept start time, shown muted (`önceki saat 09:30`). */
  keptTimeLabel: string | null;
}

export type TimelineMode = 'day' | 'ideas';

function dayDelta(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number) as [number, number, number];
  const [ty, tm, td] = to.split('-').map(Number) as [number, number, number];
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000);
}

function endView(item: ItineraryItem): { label: string | null; minutes: number | null } {
  const start = startMs(item);
  if (start === null) {
    return { label: null, minutes: null };
  }
  const explicit = item.end_local !== null && item.end_tz !== null;
  const endInstant: IsoInstant | null = effectiveEnd(item);
  if (endInstant === null) {
    return { label: null, minutes: null };
  }
  const minutes = Math.round((Date.parse(endInstant) - start) / 60_000);
  const tz = (explicit ? item.end_tz : item.start_tz) as IanaZone;
  const local = explicit ? item.end_local : fromInstant(endInstant, tz);
  const time = timeOf(local);
  if (time === null) {
    return { label: null, minutes };
  }
  const delta = dayDelta(dateOf(item.start_local) ?? '', dateOf(local) ?? '');
  if (explicit) {
    // A transport can arrive on the previous local date (eastbound across the date line): `−1`.
    const badge = delta === 0 ? '' : delta > 0 ? ` +${delta}` : ` −${Math.abs(delta)}`;
    return { label: `${time}${badge}`, minutes };
  }
  return { label: delta > 0 ? `≈ ${time} +${delta}` : `≈ ${time}`, minutes };
}

export function buildRowViews(
  items: readonly ItineraryItem[],
  dayTz: string,
  mode: TimelineMode,
): RowView[] {
  if (mode === 'ideas') {
    return items.map((item) => ({
      timeLabel: null,
      endLabel: null,
      durationLabel:
        item.duration_minutes !== null ? `≈ ${formatDuration(item.duration_minutes)}` : null,
      durationSpoken:
        item.duration_minutes !== null ? `yaklaşık ${speakDuration(item.duration_minutes)}` : null,
      zoneNote: null,
      overlapWith: null,
      outOfOrder: false,
      gapBeforeMinutes: null,
      keptTimeLabel: timeOf(item.start_local),
    }));
  }

  const titleById = new Map(items.map((item) => [item.id, item.title]));
  const overlapWith = new Map<string, string>();
  for (const pair of findOverlaps(items)) {
    if (!overlapWith.has(pair.aId)) overlapWith.set(pair.aId, titleById.get(pair.bId) ?? '');
    if (!overlapWith.has(pair.bId)) overlapWith.set(pair.bId, titleById.get(pair.aId) ?? '');
  }
  const gapBefore = new Map(findGaps(items).map((gap) => [gap.afterId, gap.minutes]));

  return items.map((item) => {
    const end = endView(item);
    const hasExplicitEnd = item.end_local !== null && item.start_local !== null;
    const approx = !hasExplicitEnd && item.duration_minutes !== null;
    // Duration-only rows still show the duration chip; start+end shows the exact span.
    const minutes = hasExplicitEnd ? end.minutes : item.duration_minutes;
    return {
      timeLabel: timeOf(item.start_local),
      endLabel: end.label,
      durationLabel:
        minutes === null ? null : approx ? `≈ ${formatDuration(minutes)}` : formatDuration(minutes),
      durationSpoken:
        minutes === null
          ? null
          : approx
            ? `yaklaşık ${speakDuration(minutes)}`
            : speakDuration(minutes),
      zoneNote: item.start_tz !== null && item.start_tz !== dayTz ? cityOf(item.start_tz) : null,
      overlapWith: overlapWith.get(item.id) ?? null,
      outOfOrder: isOutOfOrder(items, item.id),
      gapBeforeMinutes: gapBefore.get(item.id) ?? null,
      keptTimeLabel: null,
    };
  });
}

/** The rows that sit directly before and after `id` in `list`: what reorderItem needs. */
export function neighboursOf(
  list: readonly { id: string }[],
  id: string,
): { afterItemId: string | null; beforeItemId: string | null } {
  const index = list.findIndex((row) => row.id === id);
  return {
    afterItemId: index > 0 ? (list[index - 1]?.id ?? null) : null,
    beforeItemId: index >= 0 ? (list[index + 1]?.id ?? null) : null,
  };
}

/** Body of the "Saat sırası bozuluyor" prompt, naming the timed row the item now contradicts. */
export function outOfOrderMessage(list: readonly ItineraryItem[], id: string): string {
  const index = list.findIndex((row) => row.id === id);
  const item = list[index];
  const own = item === undefined ? null : startMs(item);
  const time = item === undefined ? '' : (timeOf(item.start_local) ?? '');
  const lead = `"${item?.title ?? ''}" için saat ${time}, ama `;
  for (let i = index - 1; i >= 0; i -= 1) {
    const other = list[i];
    const s = other === undefined ? null : startMs(other);
    if (other !== undefined && s !== null) {
      if (own !== null && own < s) {
        return `${lead}saat ${timeOf(other.start_local)} olan öğenin altına koydun. Saati ne yapalım?`;
      }
      break;
    }
  }
  for (let i = index + 1; i < list.length; i += 1) {
    const other = list[i];
    if (other !== undefined && startMs(other) !== null) {
      return `${lead}saat ${timeOf(other.start_local)} olan öğenin üstüne koydun. Saati ne yapalım?`;
    }
  }
  return `Sıra saat sırasıyla uyuşmuyor. Saati ne yapalım?`;
}

/** One composed accessible label per row (spec: "09:30–11:00, Kolezyum turu, Aktivite, ..."). */
export function rowAccessibilityLabel(item: ItineraryItem, view: RowView): string {
  const when =
    view.timeLabel === null
      ? 'Saatsiz'
      : view.endLabel === null
        ? view.timeLabel
        : `${view.timeLabel}–${view.endLabel.replace('≈ ', '')}`;
  const parts = [when, item.title, KIND_LABEL[item.kind]];
  if (view.durationSpoken !== null) parts.push(view.durationSpoken);
  if (item.location_text !== null && item.location_text !== '') parts.push(item.location_text);
  let label = parts.join(', ');
  if (view.outOfOrder) label += '. Saat sırası dışında';
  if (view.overlapWith !== null) label += `. Saat çakışıyor: ${view.overlapWith}`;
  return label;
}

/** `Saatler Rome saatiyle · cihazından 2 sa ileri`, or null when the device clock matches. */
export function zoneLine(dayTz: string, date: string): string | null {
  const noon = `${date}T12:00` as LocalDateTime;
  const instant = Date.parse(toInstant(noon, dayTz as IanaZone).instant);
  const dayOffsetMin = Math.round((Date.parse(`${date}T12:00:00Z`) - instant) / 60_000);
  // getTimezoneOffset is minutes WEST of UTC, so its negation is the device's offset east.
  const deviceOffsetMin = -new Date(instant).getTimezoneOffset();
  const diff = dayOffsetMin - deviceOffsetMin;
  if (diff === 0) {
    return null;
  }
  return `Saatler ${cityOf(dayTz)} saatiyle · cihazından ${formatDuration(Math.abs(diff))} ${diff > 0 ? 'ileri' : 'geri'}`;
}
