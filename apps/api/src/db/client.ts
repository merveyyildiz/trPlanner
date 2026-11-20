import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres, { type Sql } from 'postgres';

function getConnectionString(): string {
  const url =
    process.env['DATABASE_URL'] ?? 'postgres://trplanner:trplanner_dev@localhost:5432/trplanner';
  if (process.env['NODE_ENV'] === 'test') {
    // Test runs wipe tables; refuse to connect to anything but a *_test database.
    const name = decodeURIComponent(new URL(url).pathname.replace(/^\//, ''));
    if (!name.endsWith('_test')) {
      throw new Error(
        `Refusing to connect to database "${name}" in test mode: its name must end with "_test".`,
      );
    }
  }
  return url;
}

let queryClient: Sql | undefined;
let dbInstance: PostgresJsDatabase | undefined;

function getQueryClient(): Sql {
  if (!queryClient) {
    queryClient = postgres(getConnectionString());
  }
  return queryClient;
}

export function getDb(): PostgresJsDatabase {
  if (!dbInstance) {
    dbInstance = drizzle(getQueryClient());
  }
  return dbInstance;
}

export async function pingDatabase(): Promise<boolean> {
  try {
    await getQueryClient()`SELECT 1`;
    return true;
  } catch {
    return false;
  }
}
