const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// Hand-rolled instead of Intl.RelativeTimeFormat: Hermes' Intl coverage varies by platform and
// this string has to read the same offline on every device.
export function formatRelativeTime(from: Date, now: Date): string {
  const elapsed = Math.max(0, now.getTime() - from.getTime());
  if (elapsed < MINUTE) {
    return 'az önce';
  }
  if (elapsed < HOUR) {
    return `${Math.floor(elapsed / MINUTE)} dk önce`;
  }
  if (elapsed < DAY) {
    return `${Math.floor(elapsed / HOUR)} sa önce`;
  }
  return `${Math.floor(elapsed / DAY)} gün önce`;
}
