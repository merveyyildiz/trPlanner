import type { SQLiteDatabase } from 'expo-sqlite';
import {
  arrivalRowFor,
  mergeDerivedRows,
  stayRowsForDay,
  type ArrivalRow,
  type IsoDate,
  type MergedRow,
  type StayBand,
  type StayRow,
} from '@trplanner/shared';

import { getStaysByTripId } from '@/features/stays/repository';
import { getActiveTransportByDayId, getArrivalSources } from '@/features/transport/repository';
import type { TransportDetail } from '@/features/transport/types';
import { getTripDayById } from '@/features/trips/trip-repository';
import type { TripDay } from '@/features/trips/trip-types';

import { getItemsByDayId } from './repository';
import { neighboursOf } from './timeline-model';
import type { ItineraryItem } from './types';

// The day screen's model: the user's stored items (sort_key order) with the DERIVED rows
// (transport arrivals, stay check-in/out) interleaved by shared mergeDerivedRows, plus the
// "staying at" bands. Derived rows are computed on every read and never written, never synced.

export type DerivedRow = ArrivalRow | StayRow;
export type DayRow = MergedRow<ItineraryItem, DerivedRow>;

export interface DayTimeline {
  day: TripDay | null;
  rows: DayRow[];
  bands: StayBand[];
  /** Active transport details of this day's own items, by item id (for row labels). */
  transportByItemId: Record<string, TransportDetail>;
  /** The transports behind this day's derived arrival rows (their items live on another day). */
  arrivalSources: Record<string, { item: ItineraryItem; transport: TransportDetail | null }>;
}

const EMPTY: DayTimeline = {
  day: null,
  rows: [],
  bands: [],
  transportByItemId: {},
  arrivalSources: {},
};

export async function loadDayTimeline(db: SQLiteDatabase, dayId: string): Promise<DayTimeline> {
  const day = await getTripDayById(db, dayId);
  if (day === null) {
    return EMPTY;
  }
  const date = day.date as IsoDate;
  const items = await getItemsByDayId(db, dayId);
  const details = await getActiveTransportByDayId(db, dayId);
  const stays = await getStaysByTripId(db, day.trip_id);
  const arrivals = await getArrivalSources(db, day.trip_id, dayId, date);

  const stayRows = stayRowsForDay(stays, date);
  const arrivalRows: ArrivalRow[] = [];
  const arrivalSources: DayTimeline['arrivalSources'] = {};
  for (const source of arrivals) {
    const row = arrivalRowFor(source.item, source.transport);
    if (row !== null && row.date === date) {
      arrivalRows.push(row);
      arrivalSources[source.item.id] = source;
    }
  }
  return {
    day,
    rows: mergeDerivedRows<ItineraryItem, DerivedRow>(items, [...arrivalRows, ...stayRows.rows]),
    bands: stayRows.bands,
    transportByItemId: Object.fromEntries(details.map((detail) => [detail.id, detail])),
    arrivalSources,
  };
}

/** Only the stored items of a merged list: the only rows that take part in ordering. */
export function storedItemsOf(rows: readonly DayRow[]): ItineraryItem[] {
  return rows.flatMap((row) => (row.kind === 'stored' ? [row.item] : []));
}

/**
 * Reorder neighbours for `id` among the STORED rows. Derived rows are skipped, so dropping an item
 * next to a check-in or arrival row writes a key relative to real items only (AGENTS rule 2).
 */
export function storedNeighboursOf(
  rows: readonly DayRow[],
  id: string,
): { afterItemId: string | null; beforeItemId: string | null } {
  return neighboursOf(storedItemsOf(rows), id);
}
