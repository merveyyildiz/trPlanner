declare const __brand: unique symbol;
type Brand<T, B extends string> = T & { readonly [__brand]: B };

export type IsoDate = Brand<string, 'IsoDate'>;
export type IsoInstant = Brand<string, 'IsoInstant'>;
export type LocalDateTime = Brand<string, 'LocalDateTime'>;
export type IanaZone = Brand<string, 'IanaZone'>;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_INSTANT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;
const LOCAL_DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

export function isIsoDate(value: string): value is IsoDate {
  return ISO_DATE_RE.test(value);
}

export function isIsoInstant(value: string): value is IsoInstant {
  return ISO_INSTANT_RE.test(value);
}

export function isLocalDateTime(value: string): value is LocalDateTime {
  return LOCAL_DATETIME_RE.test(value);
}

export function isIanaZone(value: string): value is IanaZone {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: value });
    return true;
  } catch {
    return false;
  }
}
