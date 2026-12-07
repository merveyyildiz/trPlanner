import {
  CITIES,
  TRANSPORT_FIELDS_BY_MODE,
  fromMinorUnits,
  type City,
  type TransportDetailField,
  type TransportMode,
} from '@trplanner/shared';

import { parseCost } from '@/features/itinerary/cost-form';
import { cityOf, timeOf } from '@/features/itinerary/item-format';
import { maskTime } from '@/features/itinerary/item-form';
import type { ItineraryItem } from '@/features/itinerary/types';

import {
  ARRIVAL_OFFSETS,
  arrivalLocalFor,
  defaultArrivalOffset,
  dayOffsetBetween,
  elapsedMinutes,
  type ArrivalOffset,
} from './arrival';
import { defaultTransportTitle, TRANSPORT_MESSAGES, type CreateTransportInput } from './operations';
import type { TransportDetail } from './types';

// Pure form logic for the transport form (ADR 0016 option A: one form, fields per mode). A zone is
// never typed: it comes from a city choice (ADR 0013). Fields a mode hides keep their values in
// form state; on save only the fields visible for the mode are written (hidden ones stay unchanged).

export { maskTime };

/** A picked city reduced to what the form needs: a label to show and the zone it supplies. */
export interface ZoneChoice {
  label: string;
  zone: string;
  /** Set when the user chose this city (or it was matched from a stored place name). */
  picked?: true;
}

export interface TransportFormValues {
  mode: TransportMode;
  depDate: string;
  depTime: string;
  depPlace: ZoneChoice;
  depName: string;
  depCode: string;
  /** null = not chosen yet: the default for the entered times is used. */
  arrOffset: ArrivalOffset | null;
  arrTime: string;
  /** null only in legacy callers: then the arrival zone is the departure's. */
  arrPlace: ZoneChoice | null;
  arrName: string;
  arrCode: string;
  carrier: string;
  number: string;
  terminal: string;
  gate: string;
  platform: string;
  coach: string;
  seat: string;
  travelClass: string;
  costAmount: string;
  costCurrency: string;
  bookingRef: string;
  bookingUrl: string;
  title: string;
  description: string;
}

export type TransportFormErrors = Partial<
  Record<
    'depTime' | 'arrTime' | 'depCode' | 'arrCode' | 'cost' | 'currency' | 'bookingUrl' | 'depDate',
    string
  >
>;

export type TransportFormInput = Omit<CreateTransportInput, 'tripId'>;

export const TRANSPORT_FORM_MESSAGES = {
  iata: 'IATA kodu 3 harf olmalı (örn. IST)',
  code: 'Kod 2–8 harf ya da rakam olmalı',
  url: 'Geçerli bir bağlantı gir (https://…)',
  noDay: 'Kalkış günü seç',
} as const;

const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;
const IATA = /^[A-Z]{3}$/;
const SHORT_CODE = /^[A-Z0-9]{2,8}$/;
const HTTP_URL = /^https?:\/\/\S+$/i;

export function choiceFromCity(city: City): ZoneChoice {
  return { label: city.name, zone: city.timezone, picked: true };
}

/**
 * The choice to show for a stored place: the city whose name AND zone match the stored name (so
 * Ankara and Frankfurt survive a reopen), else the best city for the zone alone.
 */
function placeChoiceFor(
  zone: string,
  name: string | null | undefined,
  preferred: readonly City[],
): ZoneChoice {
  const wanted = name?.trim().toLocaleLowerCase('tr') ?? '';
  if (wanted !== '') {
    const city = [...preferred, ...CITIES].find(
      (candidate) =>
        candidate.timezone === zone && candidate.name.toLocaleLowerCase('tr') === wanted,
    );
    if (city !== undefined) {
      return choiceFromCity(city);
    }
  }
  return zoneChoiceFor(zone, preferred);
}

/** The best label for a zone: a trip destination in it first, then any listed city, then the zone. */
export function zoneChoiceFor(zone: string, preferred: readonly City[]): ZoneChoice {
  const city =
    preferred.find((candidate) => candidate.timezone === zone) ??
    CITIES.find((candidate) => candidate.timezone === zone);
  return { label: city?.name ?? cityOf(zone), zone };
}

export function emptyTransportValues(args: {
  depDate: string;
  depPlace: ZoneChoice;
  /** Initial arrival city; it never follows later departure changes. null = follows (legacy). */
  arrPlace?: ZoneChoice | null;
  defaultCurrency: string;
}): TransportFormValues {
  return {
    mode: 'flight',
    depDate: args.depDate,
    depTime: '',
    depPlace: args.depPlace,
    depName: '',
    depCode: '',
    arrOffset: null,
    arrTime: '',
    arrPlace: args.arrPlace ?? null,
    arrName: '',
    arrCode: '',
    carrier: '',
    number: '',
    terminal: '',
    gate: '',
    platform: '',
    coach: '',
    seat: '',
    travelClass: '',
    costAmount: '',
    costCurrency: args.defaultCurrency,
    bookingRef: '',
    bookingUrl: '',
    title: '',
    description: '',
  };
}

function detailTitle(detail: TransportDetail): string {
  return defaultTransportTitle(detail.mode, {
    fromName: detail.from_name,
    toName: detail.to_name,
    fromCode: detail.from_code,
    toCode: detail.to_code,
  });
}

export function valuesFromTransport(args: {
  item: ItineraryItem;
  detail: TransportDetail | null;
  /** Date of the item's day, used when the item has no departure time. */
  dayDate: string;
  dayZone: string;
  defaultCurrency: string;
  preferred: readonly City[];
}): TransportFormValues {
  const { item, detail, preferred } = args;
  const depDate = item.start_local?.slice(0, 10) ?? args.dayDate;
  const depPlace = placeChoiceFor(item.start_tz ?? args.dayZone, detail?.from_name, preferred);
  const arrChoice =
    item.end_tz === null ? null : placeChoiceFor(item.end_tz, detail?.to_name, preferred);
  let arrOffset: ArrivalOffset | null = null;
  if (item.end_local !== null) {
    const offset = dayOffsetBetween(depDate, item.end_local.slice(0, 10));
    arrOffset = (ARRIVAL_OFFSETS as readonly number[]).includes(offset)
      ? (offset as ArrivalOffset)
      : null;
  }
  const base = emptyTransportValues({
    depDate,
    depPlace,
    defaultCurrency: args.defaultCurrency,
  });
  return {
    ...base,
    mode: detail?.mode ?? 'other',
    depTime: timeOf(item.start_local) ?? '',
    depName: detail?.from_name ?? '',
    depCode: detail?.from_code ?? '',
    arrOffset,
    arrTime: timeOf(item.end_local) ?? '',
    // Always concrete: an arrival that followed the departure would silently change its zone when
    // the departure city is edited.
    arrPlace: arrChoice ?? { label: depPlace.label, zone: depPlace.zone },
    arrName: detail?.to_name ?? '',
    arrCode: detail?.to_code ?? '',
    carrier: detail?.carrier ?? '',
    number: detail?.number ?? '',
    terminal: detail?.terminal ?? '',
    gate: detail?.gate ?? '',
    platform: detail?.platform ?? '',
    coach: detail?.coach ?? '',
    seat: detail?.seat ?? '',
    travelClass: detail?.travel_class ?? '',
    costAmount:
      item.cost_minor !== null && item.cost_currency !== null
        ? fromMinorUnits(item.cost_minor, item.cost_currency).replace('.', ',')
        : '',
    costCurrency: item.cost_currency ?? args.defaultCurrency,
    bookingRef: item.booking_ref ?? '',
    bookingUrl: item.booking_url ?? '',
    // A title that is just the composed route title is "automatic": blank it so it follows edits.
    title: detail !== null && item.title === detailTitle(detail) ? '' : item.title,
    description: item.description ?? '',
  };
}

export function isTransportDirty(a: TransportFormValues, b: TransportFormValues): boolean {
  return JSON.stringify(a) !== JSON.stringify(b);
}

export function isFieldVisible(mode: TransportMode, field: TransportDetailField): boolean {
  return TRANSPORT_FIELDS_BY_MODE[mode].includes(field);
}

/** Zone of the arrival: its own choice, else the departure's. */
export function arrivalZone(values: TransportFormValues): ZoneChoice {
  return values.arrPlace ?? values.depPlace;
}

export interface TransportPreview {
  offset: ArrivalOffset;
  /** Whether the offset was chosen by the user (false = the computed default). */
  offsetChosen: boolean;
  arrivalDate: string | null;
  /** Elapsed minutes across the two zones; null until both times are valid. */
  minutes: number | null;
  /** The arrival INSTANT is before the departure instant (the only invalid order). */
  invalidOrder: boolean;
  /** Arrival reads earlier than departure on the same date, yet is later in time (westbound). */
  westbound: boolean;
}

/** Live readout under the arrival block: offset, duration and the westbound case. */
export function previewTransport(values: TransportFormValues): TransportPreview {
  const depOk = HH_MM.test(values.depTime);
  const arrOk = HH_MM.test(values.arrTime);
  const arrZone = arrivalZone(values).zone;
  const depLocal = `${values.depDate}T${values.depTime}`;
  const computed: ArrivalOffset =
    depOk && arrOk
      ? defaultArrivalOffset(depLocal, values.depPlace.zone, values.arrTime, arrZone)
      : 0;
  const offset = values.arrOffset ?? computed;
  if (!depOk || !arrOk) {
    return {
      offset,
      offsetChosen: values.arrOffset !== null,
      arrivalDate: arrOk
        ? arrivalLocalFor(values.depDate, offset, values.arrTime).slice(0, 10)
        : null,
      minutes: null,
      invalidOrder: false,
      westbound: false,
    };
  }
  const arrLocal = arrivalLocalFor(values.depDate, offset, values.arrTime);
  const minutes = elapsedMinutes(depLocal, values.depPlace.zone, arrLocal, arrZone);
  return {
    offset,
    offsetChosen: values.arrOffset !== null,
    arrivalDate: arrLocal.slice(0, 10),
    minutes,
    invalidOrder: minutes < 0,
    westbound: offset === 0 && values.arrTime < values.depTime && minutes >= 0,
  };
}

function codeError(mode: TransportMode, code: string): string | undefined {
  if (code === '') return undefined;
  if (mode === 'flight') return IATA.test(code) ? undefined : TRANSPORT_FORM_MESSAGES.iata;
  return SHORT_CODE.test(code) ? undefined : TRANSPORT_FORM_MESSAGES.code;
}

const nullIfBlank = (text: string): string | null => (text.trim() === '' ? null : text.trim());

export interface TransportValidation {
  errors: TransportFormErrors;
  input: TransportFormInput | null;
}

export function validateTransportForm(values: TransportFormValues): TransportValidation {
  const errors: TransportFormErrors = {};
  const { mode } = values;
  const dep = values.depTime.trim();
  const arr = values.arrTime.trim();

  if (values.depDate === '') {
    errors.depDate = TRANSPORT_FORM_MESSAGES.noDay;
  }
  if (dep !== '' && !HH_MM.test(dep)) {
    errors.depTime = TRANSPORT_MESSAGES.badTime;
  }
  if (arr !== '') {
    if (!HH_MM.test(arr)) {
      errors.arrTime = TRANSPORT_MESSAGES.badTime;
    } else if (dep === '') {
      errors.arrTime = TRANSPORT_MESSAGES.arrivalNeedsDeparture;
    } else if (errors.depTime === undefined && values.depDate !== '') {
      if (previewTransport(values).invalidOrder) {
        errors.arrTime = TRANSPORT_MESSAGES.arrivalBeforeDeparture;
      }
    }
  }

  const showCodes = isFieldVisible(mode, 'from_code');
  if (showCodes) {
    const depCodeError = codeError(mode, values.depCode.trim());
    if (depCodeError !== undefined) errors.depCode = depCodeError;
    const arrCodeError = codeError(mode, values.arrCode.trim());
    if (arrCodeError !== undefined) errors.arrCode = arrCodeError;
  }

  const cost = parseCost(values.costAmount, values.costCurrency);
  if (cost.errors.cost !== undefined) errors.cost = cost.errors.cost;
  if (cost.errors.currency !== undefined) errors.currency = cost.errors.currency;

  const bookingUrl = nullIfBlank(values.bookingUrl);
  if (bookingUrl !== null && !HTTP_URL.test(bookingUrl)) {
    errors.bookingUrl = TRANSPORT_FORM_MESSAGES.url;
  }

  if (Object.keys(errors).length > 0) {
    return { errors, input: null };
  }

  // Hidden fields are omitted (undefined = unchanged), visible empty ones are written as null.
  const visible = (field: TransportDetailField, text: string): string | null | undefined =>
    isFieldVisible(mode, field) ? nullIfBlank(text) : undefined;
  const preview = previewTransport(values);
  // A picked city with no typed place name stores the city's name, so the city survives a reopen
  // (the zone alone cannot tell Istanbul from Ankara).
  const pickedName = (
    typed: string | null | undefined,
    place: ZoneChoice | null,
  ): string | null | undefined => (typed === null && place?.picked === true ? place.label : typed);
  const fromName = pickedName(visible('from_name', values.depName), values.depPlace);
  const toName = pickedName(visible('to_name', values.arrName), values.arrPlace);
  const fromCode = visible('from_code', values.depCode);
  const toCode = visible('to_code', values.arrCode);
  const title = nullIfBlank(values.title);

  return {
    errors,
    input: {
      mode,
      title:
        title ??
        defaultTransportTitle(mode, {
          fromName: fromName ?? null,
          toName: toName ?? null,
          fromCode: fromCode ?? null,
          toCode: toCode ?? null,
        }),
      description: nullIfBlank(values.description),
      departureDate: values.depDate,
      departureTime: dep === '' ? null : dep,
      departureTz: values.depPlace.zone,
      arrivalOffset: preview.offset,
      arrivalTime: arr === '' ? null : arr,
      arrivalTz: arrivalZone(values).zone,
      carrier: visible('carrier', values.carrier),
      number: visible('number', values.number),
      fromName,
      toName,
      fromCode,
      toCode,
      terminal: visible('terminal', values.terminal),
      gate: visible('gate', values.gate),
      platform: visible('platform', values.platform),
      coach: visible('coach', values.coach),
      seat: visible('seat', values.seat),
      travelClass: visible('travel_class', values.travelClass),
      bookingRef: nullIfBlank(values.bookingRef),
      bookingUrl,
      costMinor: cost.costMinor,
      costCurrency: cost.costCurrency,
    },
  };
}
