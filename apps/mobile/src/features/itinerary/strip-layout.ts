export const STRIP_CHIP_MIN_WIDTH = 72;
export const STRIP_CHIP_MAX_WIDTH = 128;
// Up to this many chips share the row; more than that scroll at the share one of four would get.
export const STRIP_FILL_COUNT = 4;

/**
 * Width of one chip in the day strip: the row is split between at most `STRIP_FILL_COUNT` chips, so
 * a short trip fills the row and a long one scrolls with chips of a steady size. Clamped so chips
 * stay tappable on narrow screens and do not stretch on wide ones. Before the row is measured
 * (width 0) the minimum is used.
 */
export function stripChipWidth(containerWidth: number, chipCount: number, gap: number): number {
  if (containerWidth <= 0 || chipCount <= 0) {
    return STRIP_CHIP_MIN_WIDTH;
  }
  const columns = Math.min(chipCount, STRIP_FILL_COUNT);
  const share = (containerWidth - gap * (columns - 1)) / columns;
  return Math.floor(Math.min(STRIP_CHIP_MAX_WIDTH, Math.max(STRIP_CHIP_MIN_WIDTH, share)));
}
