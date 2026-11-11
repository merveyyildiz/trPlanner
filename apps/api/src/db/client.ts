import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres, { type Sql } from 'postgres';

function getConnectionString(): string {
  return (
    process.env['DATABASE_URL'] ?? 'postgres://trplanner:trplanner_dev@localhost:5432/trplanner'
  );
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
