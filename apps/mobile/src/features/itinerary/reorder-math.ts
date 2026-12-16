// Pure maths of the drag-to-reorder list (ADR 0011, option C). The `'worklet'` functions run on the
// UI thread while a row is dragged; they are plain TypeScript, so they are unit-tested without
// Reanimated. Rows have no gap between them: a row's slot is the sum of the heights above it.

/** Returns a copy of `data` with the element at `from` moved to index `to`. */
export function moveItem<T>(data: readonly T[], from: number, to: number): T[] {
  const next = [...data];
  const [moved] = next.splice(from, 1);
  if (moved === undefined) {
    return next;
  }
  next.splice(to, 0, moved);
  return next;
}

export function identityOrder(length: number): number[] {
  'worklet';
  return Array.from({ length }, (_, index) => index);
}

/** Top offset of every row, indexed by the row's ORIGINAL index, for the given display order. */
export function layoutTops(order: readonly number[], heights: readonly number[]): number[] {
  'worklet';
  const tops: number[] = new Array<number>(order.length).fill(0);
  let y = 0;
  for (const index of order) {
    tops[index] = y;
    y += heights[index] ?? 0;
  }
  return tops;
}

/**
 * Display position the dragged row should take. The row swaps with a neighbour once its centre
 * passes the neighbour's centre in the CURRENT layout; each swap moves the neighbour into the
 * dragged row's slot, so a row resting in its own slot never swaps and a swap cannot flip back.
 */
export function targetPosition(
  order: readonly number[],
  heights: readonly number[],
  dragged: number,
  draggedTop: number,
): number {
  'worklet';
  const draggedHeight = heights[dragged] ?? 0;
  const center = draggedTop + draggedHeight / 2;
  let position = order.indexOf(dragged);
  let slotTop = layoutTops(order, heights)[dragged] ?? 0;
  while (position < order.length - 1) {
    const height = heights[order[position + 1] as number] ?? 0;
    if (center <= slotTop + draggedHeight + height / 2) {
      break;
    }
    slotTop += height;
    position += 1;
  }
  while (position > 0) {
    const height = heights[order[position - 1] as number] ?? 0;
    if (center >= slotTop - height / 2) {
      break;
    }
    slotTop -= height;
    position -= 1;
  }
  return position;
}

/** The order after moving `dragged` (an original index) to display position `target`. */
export function moveInOrder(order: readonly number[], dragged: number, target: number): number[] {
  'worklet';
  const next = order.filter((index) => index !== dragged);
  next.splice(target, 0, dragged);
  return next;
}

/** Scroll step per frame: grows with how deep the pointer is inside the edge zone, 0 outside. */
export function autoScrollStep(
  pointerY: number,
  viewHeight: number,
  edge: number,
  maxStep: number,
): number {
  'worklet';
  if (pointerY < edge) {
    return -maxStep * Math.min(1, (edge - pointerY) / edge);
  }
  if (pointerY > viewHeight - edge) {
    return maxStep * Math.min(1, (pointerY - (viewHeight - edge)) / edge);
  }
  return 0;
}
