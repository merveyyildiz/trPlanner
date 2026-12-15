// Bridges the trip form's `YYYY-MM-DD` strings and the native date picker's Date objects.
// Noon local time keeps the calendar day stable whatever the device timezone does around midnight.

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `2026-05-12` -> a Date on that calendar day, or null when the text is not a real date. */
export function parseIsoDate(value: string): Date | null {
  const match = ISO_DATE.exec(value.trim());
  if (match === null) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(year, month - 1, day, 12, 0, 0, 0);
  const sameDay =
    date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
  return sameDay ? date : null;
}

/** The picked calendar day as `YYYY-MM-DD` (local day, not UTC). */
export function toIsoDate(date: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** What the picker opens on: the typed date, else the fallback (the start date for the end card), else today. */
export function pickerStartDate(value: string, fallback: string | null): Date {
  return parseIsoDate(value) ?? (fallback === null ? null : parseIsoDate(fallback)) ?? new Date();
}
