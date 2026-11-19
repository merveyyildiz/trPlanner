export interface MergeResult {
  merged: Record<string, unknown>;
  contestedFields: string[];
  isDeleteConflict: boolean;
}

// JSON.stringify gives deep equality for the JSON-shaped values rows contain; undefined (absent
// key) is treated like null so a missing base field does not look like a change.
function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/**
 * Field-level 3-way merge. `base` is the state both sides started from, `mine` the local edit,
 * `theirs` the current server state. Fields in `autoResolveFields` (presentation-only, e.g.
 * `sort_key`) never contest: the server value wins.
 */
export function threeWayMerge(
  base: Record<string, unknown>,
  mine: Record<string, unknown>,
  theirs: Record<string, unknown>,
  autoResolveFields: string[] = [],
): MergeResult {
  const merged: Record<string, unknown> = {};
  const contestedFields: string[] = [];
  const fields = new Set([...Object.keys(mine), ...Object.keys(theirs)]);

  for (const field of fields) {
    const b = base[field];
    const m = mine[field];
    const t = theirs[field];
    // Patches are partial: an absent key means "not touched on that side".
    if (!(field in mine)) {
      merged[field] = t;
    } else if (!(field in theirs)) {
      merged[field] = m;
    } else if (same(m, b)) {
      merged[field] = t;
    } else if (same(t, b)) {
      merged[field] = m;
    } else if (same(m, t)) {
      merged[field] = m;
    } else if (autoResolveFields.includes(field)) {
      merged[field] = t;
    } else {
      // Contested: keep the server value in the merged row; the caller records both sides.
      merged[field] = t;
      contestedFields.push(field);
    }
  }

  const mineDeleted = mine['deleted_at'] !== undefined && mine['deleted_at'] !== null;
  const theirsDeleted = theirs['deleted_at'] !== undefined && theirs['deleted_at'] !== null;

  return { merged, contestedFields, isDeleteConflict: mineDeleted !== theirsDeleted };
}
