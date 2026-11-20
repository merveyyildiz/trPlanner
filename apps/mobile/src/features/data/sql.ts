// Shared SQL builders for the synced tables. Column lists are fixed allowlists in each
// repository: identifiers are never built from external input.

export const SYNC_COLUMNS = [
  'version',
  'server_seq',
  'created_at',
  'updated_at',
  'deleted_at',
] as const;

export type SqlValue = string | number | null;

export function upsertSql(table: string, columns: readonly string[]): string {
  const all = ['id', ...columns];
  const placeholders = all.map(() => '?').join(', ');
  const updates = columns.map((column) => `${column} = excluded.${column}`).join(', ');
  // ON CONFLICT DO UPDATE instead of INSERT OR REPLACE: REPLACE deletes the row first, which
  // trips the foreign keys of children that still point at it.
  return `INSERT INTO ${table} (${all.join(', ')}) VALUES (${placeholders})
          ON CONFLICT(id) DO UPDATE SET ${updates}`;
}

export function valuesOf(row: object, columns: readonly string[]): SqlValue[] {
  const record = row as Record<string, SqlValue | undefined>;
  return ['id', ...columns].map((column) => record[column] ?? null);
}
