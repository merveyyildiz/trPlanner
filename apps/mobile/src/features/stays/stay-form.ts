import { fromMinorUnits, stayNights } from '@trplanner/shared';

import { parseCost } from '@/features/itinerary/cost-form';
import { maskTime } from '@/features/itinerary/item-form';

import { STAY_MESSAGES, type CreateStayInput } from './operations';
import type { Stay } from './types';

// Pure form logic for the stay form. A stay has no timezone field (ADR 0013): its zone is the
// check-in day's, set by the data layer. Dates are picked from the trip's own days, so they stay
// within the trip; the bounds check below is the same rule stated once more (STAY_MESSAGES).

export { maskTime };

export interface StayFormValues {
  name: string;
  address: string;
  checkInDate: string;
  checkInTime: string;
  checkOutDate: string;
  checkOutTime: string;
  costAmount: string;
  costCurrency: string;
  bookingRef: string;
  bookingUrl: string;
}

export type StayFormErrors = Partial<
  Record<
    | 'name'
    | 'checkInDate'
    | 'checkOutDate'
    | 'checkInTime'
    | 'checkOutTime'
    | 'cost'
    | 'currency'
    | 'bookingUrl',
    string
  >
>;

export type StayFormInput = Omit<CreateStayInput, 'tripId'>;

export const STAY_FORM_MESSAGES = {
  nameRequired: 'Ad gerekli',
  timeRange: 'Saat 00:00–23:59 arasında olmalı',
  nights: 'Çıkış en az bir gece sonra olmalı.',
  afterCheckIn: 'Girişten sonra olmalı',
  noCheckOut: 'Çıkış günü seç',
  noCheckIn: 'Giriş günü seç',
  url: 'Geçerli bir bağlantı gir (https://…)',
  outsideTrip: STAY_MESSAGES.outsideTrip,
} as const;

const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;
const HTTP_URL = /^https?:\/\/\S+$/i;
const nullIfBlank = (text: string): string | null => (text.trim() === '' ? null : text.trim());

export function emptyStayValues(args: {
  checkInDate: string;
  checkOutDate: string;
  defaultCurrency: string;
}): StayFormValues {
  return {
    name: '',
    address: '',
    checkInDate: args.checkInDate,
    checkInTime: '',
    checkOutDate: args.checkOutDate,
    checkOutTime: '',
    costAmount: '',
    costCurrency: args.defaultCurrency,
    bookingRef: '',
    bookingUrl: '',
  };
}

export function valuesFromStay(stay: Stay, defaultCurrency: string): StayFormValues {
  return {
    name: stay.name,
    address: stay.address ?? '',
    checkInDate: stay.check_in_date,
    checkInTime: stay.check_in_time ?? '',
    checkOutDate: stay.check_out_date,
    checkOutTime: stay.check_out_time ?? '',
    costAmount:
      stay.cost_minor !== null && stay.cost_currency !== null
        ? fromMinorUnits(stay.cost_minor, stay.cost_currency).replace('.', ',')
        : '',
    costCurrency: stay.cost_currency ?? defaultCurrency,
    bookingRef: stay.booking_ref ?? '',
    bookingUrl: stay.booking_url ?? '',
  };
}

export function isStayDirty(a: StayFormValues, b: StayFormValues): boolean {
  return (Object.keys(a) as (keyof StayFormValues)[]).some((key) => a[key] !== b[key]);
}

/** `4 gece`, or null until both dates are chosen and in order. */
export function nightsLabel(checkIn: string, checkOut: string): string | null {
  if (checkIn === '' || checkOut === '' || checkOut <= checkIn) return null;
  return `${stayNights({ check_in_date: checkIn, check_out_date: checkOut })} gece`;
}

export interface TripBounds {
  start: string | null;
  end: string | null;
}

export interface StayValidation {
  errors: StayFormErrors;
  input: StayFormInput | null;
}

export function validateStayForm(values: StayFormValues, bounds: TripBounds): StayValidation {
  const errors: StayFormErrors = {};
  const name = values.name.trim();
  if (name === '') errors.name = STAY_FORM_MESSAGES.nameRequired;

  if (values.checkInDate === '') {
    errors.checkInDate = STAY_FORM_MESSAGES.noCheckIn;
  } else if (bounds.start !== null && values.checkInDate < bounds.start) {
    errors.checkInDate = STAY_FORM_MESSAGES.outsideTrip;
  }
  if (values.checkOutDate === '') {
    errors.checkOutDate = STAY_FORM_MESSAGES.noCheckOut;
  } else if (bounds.end !== null && values.checkOutDate > bounds.end) {
    errors.checkOutDate = STAY_FORM_MESSAGES.outsideTrip;
  } else if (values.checkInDate !== '' && values.checkOutDate <= values.checkInDate) {
    errors.checkOutDate = STAY_FORM_MESSAGES.nights;
  }

  const inTime = values.checkInTime.trim();
  const outTime = values.checkOutTime.trim();
  if (inTime !== '' && !HH_MM.test(inTime)) errors.checkInTime = STAY_FORM_MESSAGES.timeRange;
  if (outTime !== '' && !HH_MM.test(outTime)) errors.checkOutTime = STAY_FORM_MESSAGES.timeRange;

  const cost = parseCost(values.costAmount, values.costCurrency);
  if (cost.errors.cost !== undefined) errors.cost = cost.errors.cost;
  if (cost.errors.currency !== undefined) errors.currency = cost.errors.currency;

  const bookingUrl = nullIfBlank(values.bookingUrl);
  if (bookingUrl !== null && !HTTP_URL.test(bookingUrl)) {
    errors.bookingUrl = STAY_FORM_MESSAGES.url;
  }

  if (Object.keys(errors).length > 0) {
    return { errors, input: null };
  }
  return {
    errors,
    input: {
      name,
      address: nullIfBlank(values.address),
      checkInDate: values.checkInDate,
      checkInTime: inTime === '' ? null : inTime,
      checkOutDate: values.checkOutDate,
      checkOutTime: outTime === '' ? null : outTime,
      bookingRef: nullIfBlank(values.bookingRef),
      bookingUrl,
      costMinor: cost.costMinor,
      costCurrency: cost.costCurrency,
    },
  };
}
