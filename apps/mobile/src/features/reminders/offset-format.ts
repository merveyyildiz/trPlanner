// Turkish labels for a reminder offset (screen spec S2): normalised to the largest whole units.

function parts(minutes: number): { days: number; hours: number; mins: number } {
  return {
    days: Math.floor(minutes / 1440),
    hours: Math.floor((minutes % 1440) / 60),
    mins: minutes % 60,
  };
}

/** "3 saat", "30 dk", "1 gün", "2 sa 15 dk", "1 gün 1 sa"; 0 -> "Tam saatinde". */
export function formatOffsetAmount(minutes: number): string {
  if (minutes <= 0) return 'Tam saatinde';
  const { days, hours, mins } = parts(minutes);
  const used = [days > 0, hours > 0, mins > 0].filter(Boolean).length;
  if (used === 1) {
    if (days > 0) return `${days} gün`;
    if (hours > 0) return `${hours} saat`;
    return `${mins} dk`;
  }
  return [
    days > 0 ? `${days} gün` : null,
    hours > 0 ? `${hours} sa` : null,
    mins > 0 ? `${mins} dk` : null,
  ]
    .filter((part): part is string => part !== null)
    .join(' ');
}

/** "3 saat önce", "Tam saatinde". */
export function formatReminderOffset(minutes: number): string {
  return minutes <= 0 ? 'Tam saatinde' : `${formatOffsetAmount(minutes)} önce`;
}
