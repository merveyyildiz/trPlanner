export type SpikeRow = {
  id: string;
  label: string;
  height: number;
};

const HEIGHTS = [56, 72, 96, 120, 160, 64, 88] as const;

// Deterministic (no Math.random) so both options and the Jest test see identical rows.
export function makeSpikeRows(count = 60): SpikeRow[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `row-${i + 1}`,
    label: `Row ${i + 1}`,
    height: HEIGHTS[(i * 3 + (i % 4)) % HEIGHTS.length] ?? 72,
  }));
}

export type ReorderResult = { from: number; to: number };

export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const next = list.slice();
  const [moved] = next.splice(from, 1);
  if (moved !== undefined) {
    next.splice(to, 0, moved);
  }
  return next;
}
