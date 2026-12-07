import type { SQLiteDatabase } from 'expo-sqlite';

import type { ConflictEntry } from '@/features/trips/trip-types';

export const FIELD_LABELS: Record<string, string> = {
  name: 'Ad',
  start_date: 'Başlangıç tarihi',
  end_date: 'Bitiş tarihi',
  primary_timezone: 'Saat dilimi',
  cover_url: 'Kapak resmi',
  country_code: 'Ülke kodu',
  timezone: 'Saat dilimi',
  title: 'Başlık',
  date: 'Tarih',
  destination_id: 'Destinasyon',
  lat: 'Enlem',
  lng: 'Boylam',
  day_id: 'Gün',
  kind: 'Tür',
  description: 'Açıklama',
  start_local: 'Başlangıç saati',
  start_tz: 'Başlangıç saat dilimi',
  end_local: 'Bitiş saati',
  end_tz: 'Bitiş saat dilimi',
  duration_minutes: 'Süre (dk)',
  location_text: 'Konum',
  cost_minor: 'Tutar',
  cost_currency: 'Para birimi',
  booking_ref: 'Rezervasyon no',
  booking_url: 'Rezervasyon bağlantısı',
  mode: 'Ulaşım türü',
  carrier: 'Şirket',
  number: 'Sefer no',
  from_name: 'Kalkış yeri',
  to_name: 'Varış yeri',
  from_code: 'Kalkış kodu',
  to_code: 'Varış kodu',
  terminal: 'Terminal',
  gate: 'Kapı',
  platform: 'Peron',
  coach: 'Vagon',
  seat: 'Koltuk',
  travel_class: 'Sınıf',
  address: 'Adres',
  check_in_date: 'Giriş tarihi',
  check_in_time: 'Giriş saati',
  check_out_date: 'Çıkış tarihi',
  check_out_time: 'Çıkış saati',
};

export const ENTITY_LABELS: Record<string, string> = {
  trips: 'Gezi',
  destinations: 'Destinasyon',
  trip_days: 'Gün',
  itinerary_items: 'Öğe',
  stays: 'Konaklama',
  transport: 'Ulaşım',
};

export type ConflictGroup = {
  key: string;
  entity: string;
  entityId: string;
  conflicts: ConflictEntry[];
};

/** One group per conflicted record, in the order the conflicts were found. */
export function groupConflicts(conflicts: readonly ConflictEntry[]): ConflictGroup[] {
  const groups = new Map<string, ConflictGroup>();
  for (const conflict of conflicts) {
    const key = `${conflict.entity}:${conflict.entity_id}`;
    const group = groups.get(key);
    if (group === undefined) {
      groups.set(key, {
        key,
        entity: conflict.entity,
        entityId: conflict.entity_id,
        conflicts: [conflict],
      });
    } else {
      group.conflicts.push(conflict);
    }
  }
  return [...groups.values()];
}

export function fieldLabel(field: string): string {
  return FIELD_LABELS[field] ?? field;
}

export function entityLabel(entity: string): string {
  return ENTITY_LABELS[entity] ?? 'Kayıt';
}

/** Conflict values are stored as JSON text so null, numbers and strings survive the round trip. */
export function parseConflictValue(value: string | null): unknown {
  if (value === null) {
    return null;
  }
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

export function formatConflictValue(value: string | null): string {
  const parsed = parseConflictValue(value);
  if (parsed === null || parsed === undefined || parsed === '') {
    return 'Boş';
  }
  return typeof parsed === 'string' ? parsed : String(parsed);
}

// Deleted rows are included on purpose: a delete-vs-edit conflict is about a tombstoned record.
export async function getRecordTitle(
  db: SQLiteDatabase,
  entity: string,
  entityId: string,
): Promise<string> {
  switch (entity) {
    case 'trips': {
      const row = await db.getFirstAsync<{ name: string }>(
        'SELECT name FROM trips WHERE id = ?',
        entityId,
      );
      return row?.name ?? entityLabel(entity);
    }
    case 'destinations': {
      const row = await db.getFirstAsync<{ name: string }>(
        'SELECT name FROM destinations WHERE id = ?',
        entityId,
      );
      return row?.name ?? entityLabel(entity);
    }
    case 'trip_days': {
      const row = await db.getFirstAsync<{ title: string | null; date: string }>(
        'SELECT title, date FROM trip_days WHERE id = ?',
        entityId,
      );
      return row === null ? entityLabel(entity) : (row.title ?? row.date);
    }
    case 'itinerary_items': {
      const row = await db.getFirstAsync<{ title: string }>(
        'SELECT title FROM itinerary_items WHERE id = ?',
        entityId,
      );
      return row?.title ?? entityLabel(entity);
    }
    case 'stays': {
      const row = await db.getFirstAsync<{ name: string }>(
        'SELECT name FROM stays WHERE id = ?',
        entityId,
      );
      return row?.name ?? entityLabel(entity);
    }
    case 'transport': {
      // The detail has no title of its own; the item it belongs to carries it.
      const row = await db.getFirstAsync<{ title: string }>(
        'SELECT title FROM itinerary_items WHERE id = ?',
        entityId,
      );
      return row?.title ?? entityLabel(entity);
    }
    default:
      return entityLabel(entity);
  }
}
