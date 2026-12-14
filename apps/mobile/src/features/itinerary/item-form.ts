import {
  MEAL_PARTY_SIZE_MAX,
  fromMinorUnits,
  itemCostIssue,
  itemTimingIssue,
  parseMoneyInput,
  type IsoDate,
  type MealType,
} from '@trplanner/shared';
import { addDays } from '@trplanner/shared/time';

import { moneyReasonMessage } from '@/features/expenses/expense-form';

import type { MealDetail } from '@/features/meals/types';
import type { MealDetailInput } from '@/features/meals/operations';

import { dateOf, timeOf } from './item-format';
import type { UpdateItemInput } from './operations';
import type { ItemKind, ItineraryItem } from './types';

// Pure form logic: string state in, validated item input out. No timezone field exists (ADR 0013):
// times are wall-clock in the day's zone, so the form only ever deals in `HH:mm`.

export type EndMode = 'end' | 'duration';

export interface ItemFormValues {
  kind: ItemKind;
  title: string;
  description: string;
  start: string;
  endMode: EndMode;
  end: string;
  duration: string;
  location: string;
  costAmount: string;
  costCurrency: string;
  bookingRef: string;
  bookingUrl: string;
  // Meal detail (only used while kind is `meal`). partySize '' = not specified.
  mealType: MealType | null;
  partySize: string;
  website: string;
}

export type FormErrors = Partial<
  Record<
    | 'title'
    | 'start'
    | 'end'
    | 'duration'
    | 'cost'
    | 'currency'
    | 'bookingUrl'
    | 'website'
    | 'partySize'
    | 'form',
    string
  >
>;

export interface FormContext {
  /** Calendar date the entered times belong to; null hides the time fields (ideas). */
  baseDate: string | null;
  zone: string;
}

export const FORM_MESSAGES = {
  titleRequired: 'Başlık gerekli',
  timeRange: 'Saat 00:00–23:59 arasında olmalı',
  endNeedsStart: 'Bitiş için önce başlangıç saati ekle',
  duration: 'Süre 1–1440 dakika arasında olmalı',
  currency: 'Para birimi seç',
  url: 'Geçerli bir bağlantı gir (https://…)',
  timing: 'Saat bilgisi tutarsız',
  cost: 'Tutar ve para birimi birlikte girilmeli',
  partySize: `Kişi sayısı 1–${MEAL_PARTY_SIZE_MAX} arasında olmalı`,
} as const;

const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;
const CURRENCY = /^[A-Z]{3}$/;
const HTTP_URL = /^https?:\/\/\S+$/i;

export function emptyFormValues(defaultCurrency: string): ItemFormValues {
  return {
    kind: 'activity',
    title: '',
    description: '',
    start: '',
    endMode: 'end',
    end: '',
    duration: '',
    location: '',
    costAmount: '',
    costCurrency: defaultCurrency,
    bookingRef: '',
    bookingUrl: '',
    mealType: null,
    partySize: '',
    website: '',
  };
}

export function valuesFromItem(
  item: ItineraryItem,
  defaultCurrency: string,
  meal: MealDetail | null = null,
): ItemFormValues {
  return {
    kind: item.kind,
    title: item.title,
    description: item.description ?? '',
    start: timeOf(item.start_local) ?? '',
    endMode: item.end_local === null && item.duration_minutes !== null ? 'duration' : 'end',
    end: timeOf(item.end_local) ?? '',
    duration: item.duration_minutes === null ? '' : String(item.duration_minutes),
    location: item.location_text ?? '',
    costAmount:
      item.cost_minor !== null && item.cost_currency !== null
        ? fromMinorUnits(item.cost_minor, item.cost_currency).replace('.', ',')
        : '',
    costCurrency: item.cost_currency ?? defaultCurrency,
    bookingRef: item.booking_ref ?? '',
    bookingUrl: item.booking_url ?? '',
    mealType: meal?.meal_type ?? null,
    partySize: meal?.party_size == null ? '' : String(meal.party_size),
    website: meal?.website ?? '',
  };
}

/** Keeps digits only and inserts the colon after the hour (`0930` -> `09:30`); never guesses `930`. */
export function maskTime(text: string): string {
  const digits = text.replace(/\D/g, '').slice(0, 4);
  return digits.length <= 2 ? digits : `${digits.slice(0, 2)}:${digits.slice(2)}`;
}

export function isDirty(a: ItemFormValues, b: ItemFormValues): boolean {
  return (Object.keys(a) as (keyof ItemFormValues)[]).some((key) => a[key] !== b[key]);
}

export interface ValidationResult {
  errors: FormErrors;
  input: UpdateItemInput | null;
  /** The meal detail fields; set only when the kind is `meal` (and the input is valid). */
  meal: MealDetailInput | null;
}

const emptyToNull = (text: string): string | null => (text.trim() === '' ? null : text.trim());

export function validateItemForm(values: ItemFormValues, ctx: FormContext): ValidationResult {
  const errors: FormErrors = {};
  const title = values.title.trim();
  if (title === '') {
    errors.title = FORM_MESSAGES.titleRequired;
  }

  const timed = ctx.baseDate !== null;
  const start = values.start.trim();
  const end = values.end.trim();
  const useEnd = values.endMode === 'end';

  let startLocal: string | null | undefined;
  let endLocal: string | null | undefined;
  if (timed) {
    startLocal = null;
    endLocal = null;
    if (start !== '') {
      if (HH_MM.test(start)) {
        startLocal = `${ctx.baseDate}T${start}`;
      } else {
        errors.start = FORM_MESSAGES.timeRange;
      }
    }
    if (useEnd && end !== '') {
      if (start === '') {
        errors.end = FORM_MESSAGES.endNeedsStart;
      } else if (!HH_MM.test(end)) {
        errors.end = FORM_MESSAGES.timeRange;
      } else if (startLocal !== null) {
        // An end earlier than the start means "ends the next day" (+1), never an error.
        const date = end < start ? addDays(ctx.baseDate as IsoDate, 1) : ctx.baseDate;
        endLocal = `${date}T${end}`;
      }
    }
  }

  let durationMinutes: number | null = null;
  const durationText = values.duration.trim();
  if ((!useEnd || !timed) && durationText !== '') {
    const parsed = Number(durationText);
    if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 1440) {
      durationMinutes = parsed;
    } else {
      errors.duration = FORM_MESSAGES.duration;
    }
  }

  const isNote = values.kind === 'note';
  let costMinor: number | null = null;
  let costCurrency: string | null = null;
  if (!isNote && values.costAmount.trim() !== '') {
    const currency = values.costCurrency.trim().toUpperCase();
    if (!CURRENCY.test(currency)) {
      errors.currency = FORM_MESSAGES.currency;
    } else {
      const parsed = parseMoneyInput(values.costAmount, currency);
      if (!parsed.ok) {
        errors.cost = moneyReasonMessage(parsed.reason, currency);
      } else {
        costMinor = parsed.minor;
        costCurrency = currency;
      }
    }
  }

  const bookingUrl = isNote ? null : emptyToNull(values.bookingUrl);
  if (bookingUrl !== null && !HTTP_URL.test(bookingUrl)) {
    errors.bookingUrl = FORM_MESSAGES.url;
  }

  const isMeal = values.kind === 'meal';
  let partySize: number | null = null;
  let website: string | null = null;
  if (isMeal) {
    const sizeText = values.partySize.trim();
    if (sizeText !== '') {
      const parsed = Number(sizeText);
      if (Number.isInteger(parsed) && parsed >= 1 && parsed <= MEAL_PARTY_SIZE_MAX) {
        partySize = parsed;
      } else {
        errors.partySize = FORM_MESSAGES.partySize;
      }
    }
    website = emptyToNull(values.website);
    if (website !== null && !HTTP_URL.test(website)) {
      errors.website = FORM_MESSAGES.url;
    }
  }

  if (Object.keys(errors).length === 0) {
    // Last line of defence: the same shared invariants the outbox and the server enforce.
    const timing = itemTimingIssue({
      start_local: startLocal ?? null,
      start_tz: startLocal == null ? null : ctx.zone,
      end_local: endLocal ?? null,
      end_tz: endLocal == null ? null : ctx.zone,
    });
    if (timing !== null) {
      errors.form = FORM_MESSAGES.timing;
    }
    if (itemCostIssue({ cost_minor: costMinor, cost_currency: costCurrency }) !== null) {
      errors.form = FORM_MESSAGES.cost;
    }
  }

  if (Object.keys(errors).length > 0) {
    return { errors, input: null, meal: null };
  }
  return {
    errors,
    input: {
      kind: values.kind,
      title,
      description: emptyToNull(values.description),
      startLocal,
      endLocal,
      durationMinutes,
      locationText: emptyToNull(values.location),
      costMinor,
      costCurrency,
      bookingRef: isNote ? null : emptyToNull(values.bookingRef),
      bookingUrl,
    },
    meal: isMeal ? { mealType: values.mealType, partySize, website } : null,
  };
}

/** Calendar date the form's times belong to: the item's own date when it has one, else the day's. */
export function formBaseDate(item: ItineraryItem | null, dayDate: string | null): string | null {
  return dateOf(item?.start_local ?? null) ?? dayDate;
}
