import type { SQLiteDatabase } from 'expo-sqlite';

import { expenseCategoryLabel } from '@/features/expenses/types';
import { formatMoney } from '@/features/itinerary/item-format';
import { formatReminderOffset } from '@/features/reminders/offset-format';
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
  meal_type: 'Öğün',
  party_size: 'Kişi sayısı',
  website: 'Web sitesi',
  body: 'Not metni',
  pinned: 'Sabitlenmiş',
  offset_minutes: 'Hatırlatma zamanı',
  amount_minor: 'Tutar',
  currency: 'Para birimi',
  category: 'Kategori',
  spent_on: 'Tarih',
  note: 'Not',
  item_id: 'Bağlantı',
  stay_id: 'Bağlantı',
};

// Labels that differ per record type (a budget's amount is not an expense's amount).
const ENTITY_FIELD_LABELS: Record<string, Record<string, string>> = {
  expense_budgets: { amount_minor: 'Bütçe tutarı' },
};

export const ENTITY_LABELS: Record<string, string> = {
  trips: 'Gezi',
  destinations: 'Destinasyon',
  trip_days: 'Gün',
  itinerary_items: 'Öğe',
  stays: 'Konaklama',
  transport: 'Ulaşım',
  meal_details: 'Öğün',
  notes: 'Not',
  reminders: 'Hatırlatma',
  expenses: 'Harcama',
  expense_budgets: 'Bütçe',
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

export function fieldLabel(field: string, entity: string | null = null): string {
  return (
    (entity === null ? undefined : ENTITY_FIELD_LABELS[entity]?.[field]) ??
    FIELD_LABELS[field] ??
    field
  );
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

const MEAL_TYPE_LABELS: Record<string, string> = {
  breakfast: 'Kahvaltı',
  brunch: 'Brunch',
  lunch: 'Öğle',
  dinner: 'Akşam',
  coffee: 'Kahve',
  snack: 'Atıştırmalık',
  drinks: 'İçki',
};

/**
 * `currency` is the currency of the same record (the paired conflict row or the stored row); an
 * amount without one is shown as the plain number, never guessed.
 */
export function formatConflictValue(
  value: string | null,
  field: string | null = null,
  currency: string | null = null,
): string {
  const parsed = parseConflictValue(value);
  if ((field === 'item_id' || field === 'stay_id') && (parsed === null || parsed === '')) {
    return 'Bağlantı yok';
  }
  if (parsed === null || parsed === undefined || parsed === '') {
    return 'Boş';
  }
  if (field === 'amount_minor' && typeof parsed === 'number' && currency !== null) {
    return formatMoney(parsed, currency);
  }
  if (field === 'category' && typeof parsed === 'string') {
    return expenseCategoryLabel(parsed);
  }
  if ((field === 'item_id' || field === 'stay_id') && typeof parsed === 'string') {
    return 'Bağlı kayıt';
  }
  if (typeof parsed === 'boolean') {
    return parsed ? 'Evet' : 'Hayır';
  }
  if (field === 'offset_minutes' && typeof parsed === 'number') {
    return formatReminderOffset(parsed);
  }
  if (field === 'meal_type' && typeof parsed === 'string') {
    return MEAL_TYPE_LABELS[parsed] ?? parsed;
  }
  return typeof parsed === 'string' ? parsed : String(parsed);
}

/** A note has no title: its first line stands in, capped so a long line cannot fill the sheet. */
function firstLine(body: string): string {
  const line = body.split('\n', 1)[0]?.trim() ?? '';
  return line.length > 60 ? `${line.slice(0, 57)}…` : line;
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
    case 'notes': {
      const row = await db.getFirstAsync<{ body: string }>(
        'SELECT body FROM notes WHERE id = ?',
        entityId,
      );
      return row === null ? entityLabel(entity) : firstLine(row.body);
    }
    case 'reminders': {
      // A reminder has no title of its own; the event it points at carries it.
      const row = await db.getFirstAsync<{ title: string | null }>(
        `SELECT COALESCE(i.title, s.name) AS title FROM reminders r
           LEFT JOIN itinerary_items i ON i.id = r.item_id
           LEFT JOIN stays s ON s.id = r.stay_id
          WHERE r.id = ?`,
        entityId,
      );
      return row?.title ?? entityLabel(entity);
    }
    case 'expenses': {
      // Own title, else the category label.
      const row = await db.getFirstAsync<{ title: string | null; category: string }>(
        'SELECT title, category FROM expenses WHERE id = ?',
        entityId,
      );
      return row === null ? entityLabel(entity) : (row.title ?? expenseCategoryLabel(row.category));
    }
    case 'expense_budgets': {
      const row = await db.getFirstAsync<{ category: string }>(
        'SELECT category FROM expense_budgets WHERE id = ?',
        entityId,
      );
      return row === null ? entityLabel(entity) : expenseCategoryLabel(row.category);
    }
    case 'meal_details':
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
