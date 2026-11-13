import { DatabaseSync } from 'node:sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';

// A real SQLite engine (Node's built-in) behind the slice of the expo-sqlite API the repositories
// use, so repository, outbox and sync tests exercise genuine SQL, constraints and transactions
// instead of mocks.

type Params = (string | number | bigint | null | Uint8Array)[];

function flatten(params: unknown[]): Params {
  const first = params[0];
  return (Array.isArray(first) ? first : params) as Params;
}

export function createTestDb(): SQLiteDatabase {
  const raw = new DatabaseSync(':memory:');
  const adapter = {
    async execAsync(sql: string): Promise<void> {
      raw.exec(sql);
    },
    async runAsync(sql: string, ...params: unknown[]): Promise<{ changes: number }> {
      const result = raw.prepare(sql).run(...flatten(params));
      return { changes: Number(result.changes) };
    },
    async getFirstAsync<T>(sql: string, ...params: unknown[]): Promise<T | null> {
      const row = raw.prepare(sql).get(...flatten(params));
      return (row ?? null) as T | null;
    },
    async getAllAsync<T>(sql: string, ...params: unknown[]): Promise<T[]> {
      return raw.prepare(sql).all(...flatten(params)) as T[];
    },
    async withTransactionAsync(work: () => Promise<void>): Promise<void> {
      raw.exec('BEGIN');
      try {
        await work();
        raw.exec('COMMIT');
      } catch (error) {
        raw.exec('ROLLBACK');
        throw error;
      }
    },
  };
  return adapter as unknown as SQLiteDatabase;
}
