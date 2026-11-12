import type { SQLiteDatabase } from 'expo-sqlite';

// SQLite on one connection cannot nest BEGIN, and a user edit can land while a sync page is being
// applied. Every write transaction goes through this queue so they run strictly one at a time.
const tails = new WeakMap<SQLiteDatabase, Promise<unknown>>();

export function runInTransaction<T>(
  db: SQLiteDatabase,
  work: (db: SQLiteDatabase) => Promise<T>,
): Promise<T> {
  const previous = tails.get(db) ?? Promise.resolve();
  const next = previous.then(
    () => runOnce(db, work),
    () => runOnce(db, work),
  );
  tails.set(db, next);
  return next;
}

async function runOnce<T>(
  db: SQLiteDatabase,
  work: (db: SQLiteDatabase) => Promise<T>,
): Promise<T> {
  // A holder array: assignments inside the callback are invisible to control-flow narrowing.
  const out: T[] = [];
  await db.withTransactionAsync(async () => {
    out.push(await work(db));
  });
  return out[0] as T;
}
