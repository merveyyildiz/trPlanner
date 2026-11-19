import { describe, expect, it } from 'vitest';

import { threeWayMerge } from '../three-way-merge.js';

describe('threeWayMerge', () => {
  it('auto-merges non-overlapping changes', () => {
    const base = { title: 'A', description: 'x' };
    const result = threeWayMerge(base, { title: 'B' }, { description: 'y' });
    expect(result.merged).toEqual({ title: 'B', description: 'y' });
    expect(result.contestedFields).toEqual([]);
    expect(result.isDeleteConflict).toBe(false);
  });

  it('does not contest identical changes', () => {
    const result = threeWayMerge({ title: 'A' }, { title: 'B' }, { title: 'B' });
    expect(result.merged).toEqual({ title: 'B' });
    expect(result.contestedFields).toEqual([]);
  });

  it('contests different changes to the same field and keeps theirs in merged', () => {
    const result = threeWayMerge({ title: 'A' }, { title: 'B' }, { title: 'C' });
    expect(result.contestedFields).toEqual(['title']);
    expect(result.merged).toEqual({ title: 'C' });
  });

  it('auto-resolves listed fields with the server value', () => {
    const result = threeWayMerge(
      { sort_key: 'a', title: 'A' },
      { sort_key: 'b', title: 'B' },
      { sort_key: 'c', title: 'C' },
      ['sort_key'],
    );
    expect(result.contestedFields).toEqual(['title']);
    expect(result.merged['sort_key']).toBe('c');
  });

  it('flags delete vs edit in both directions', () => {
    const remoteDelete = threeWayMerge(
      { title: 'A', deleted_at: null },
      { title: 'B' },
      { title: 'A', deleted_at: '2026-01-01T00:00:00Z' },
    );
    expect(remoteDelete.isDeleteConflict).toBe(true);

    const localDelete = threeWayMerge(
      { title: 'A', deleted_at: null },
      { deleted_at: '2026-01-01T00:00:00Z' },
      { title: 'C', deleted_at: null },
    );
    expect(localDelete.isDeleteConflict).toBe(true);

    const bothDeleted = threeWayMerge(
      { deleted_at: null },
      { deleted_at: '2026-01-01T00:00:00Z' },
      { deleted_at: '2026-01-02T00:00:00Z' },
    );
    expect(bothDeleted.isDeleteConflict).toBe(false);
  });

  it('returns an empty merge when nothing changed', () => {
    const result = threeWayMerge({ title: 'A' }, {}, {});
    expect(result).toEqual({ merged: {}, contestedFields: [], isDeleteConflict: false });
  });

  it('handles null values', () => {
    expect(threeWayMerge({ d: null }, { d: 'x' }, { d: null }).merged).toEqual({ d: 'x' });
    expect(threeWayMerge({ d: 'a' }, { d: null }, { d: 'b' }).contestedFields).toEqual(['d']);
    const bothNull = threeWayMerge({ d: 'a' }, { d: null }, { d: null });
    expect(bothNull.contestedFields).toEqual([]);
    expect(bothNull.merged).toEqual({ d: null });
  });

  it('compares objects deeply', () => {
    const result = threeWayMerge({ o: { a: 1 } }, { o: { a: 1 } }, { o: { a: 2 } });
    expect(result.merged).toEqual({ o: { a: 2 } });
    expect(result.contestedFields).toEqual([]);
  });
});
