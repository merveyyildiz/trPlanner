import { IsoDateField, isIanaZone } from '@trplanner/shared';

export interface TripFormValues {
  name: string;
  startDate: string;
  endDate: string;
  timezone: string;
}

export type TripFormErrors = Partial<Record<keyof TripFormValues, string>>;

export interface ValidTripForm {
  name: string;
  startDate: string | null;
  endDate: string | null;
  primaryTimezone: string;
}

export type TripFormResult =
  { ok: true; value: ValidTripForm } | { ok: false; errors: TripFormErrors };

function validateDate(raw: string): string | undefined {
  return IsoDateField.safeParse(raw).success
    ? undefined
    : 'Tarihi YYYY-AA-GG biçiminde gir (örn. 2026-05-02).';
}

export function validateTripForm(values: TripFormValues): TripFormResult {
  const errors: TripFormErrors = {};
  const name = values.name.trim();
  const startDate = values.startDate.trim();
  const endDate = values.endDate.trim();
  const timezone = values.timezone.trim();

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
  if (timezone.length === 0 || !isIanaZone(timezone)) {
    errors.timezone = 'Geçerli bir saat dilimi gir (örn. Europe/Istanbul).';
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
      primaryTimezone: timezone,
    },
  };
}

export const TIMEZONE_SUGGESTIONS = [
  'Europe/Istanbul',
  'Europe/London',
  'Europe/Paris',
  'Europe/Rome',
  'America/New_York',
  'Asia/Tokyo',
] as const;
