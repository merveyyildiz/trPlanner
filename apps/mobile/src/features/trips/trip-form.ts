import { IsoDateField, searchCities, type City } from '@trplanner/shared';

import type { Destination } from './trip-types';

// The trip's timezone is never typed in: it comes from the destination city (ADR 0013).

export interface TripFormValues {
  name: string;
  startDate: string;
  endDate: string;
  city: City | null;
}

export type TripFormErrors = Partial<Record<keyof TripFormValues, string>>;

export interface ValidTripForm {
  name: string;
  startDate: string | null;
  endDate: string | null;
  /** null only when editing a trip whose city is unknown: its stored timezone then stays. */
  city: City | null;
}

export type TripFormResult =
  { ok: true; value: ValidTripForm } | { ok: false; errors: TripFormErrors };

function validateDate(raw: string): string | undefined {
  return IsoDateField.safeParse(raw).success
    ? undefined
    : 'Tarihi YYYY-AA-GG biçiminde gir (örn. 2026-05-02).';
}

/** A new trip needs a city (its zone); an edited trip may keep an unknown legacy zone. */
export function validateTripForm(
  values: TripFormValues,
  mode: 'create' | 'edit' = 'create',
): TripFormResult {
  const errors: TripFormErrors = {};
  const name = values.name.trim();
  const startDate = values.startDate.trim();
  const endDate = values.endDate.trim();

  if (name.length === 0) {
    errors.name = 'Seyahat adı gerekli.';
  } else if (name.length > 200) {
    errors.name = 'Seyahat adı en fazla 200 karakter olabilir.';
  }
  if (startDate.length > 0) {
    errors.startDate = validateDate(startDate);
  }
  if (endDate.length > 0) {
    errors.endDate = validateDate(endDate);
  }
  if (
    startDate.length > 0 &&
    endDate.length > 0 &&
    errors.startDate === undefined &&
    errors.endDate === undefined &&
    endDate < startDate
  ) {
    errors.endDate = 'Bitiş tarihi başlangıçtan önce olamaz.';
  }
  if (values.city === null && mode === 'create') {
    errors.city = 'Gideceğin şehri seç.';
  }

  const failed = (Object.keys(errors) as (keyof TripFormErrors)[]).filter(
    (key) => errors[key] !== undefined,
  );
  if (failed.length > 0) {
    return { ok: false, errors: Object.fromEntries(failed.map((key) => [key, errors[key]])) };
  }
  return {
    ok: true,
    value: {
      name,
      startDate: startDate.length > 0 ? startDate : null,
      endDate: endDate.length > 0 ? endDate : null,
      city: values.city,
    },
  };
}

/** The listed city a stored destination was created from, if it still matches one. */
export function cityOfDestination(destination: Destination | undefined): City | null {
  if (destination === undefined) {
    return null;
  }
  const match = searchCities(destination.name, 20).find(
    (city) =>
      (city.name === destination.name || city.nameEn === destination.name) &&
      city.timezone === destination.timezone &&
      (destination.country_code === null || city.countryCode === destination.country_code),
  );
  return match ?? null;
}

/** City search for the "Nereye?" field; empty text shows nothing rather than the whole list. */
export function searchCityOptions(query: string): City[] {
  return query.trim().length === 0 ? [] : searchCities(query, 8);
}
