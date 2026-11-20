import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { assertTestDatabaseUrl, databaseNameOf, resolveTestDatabaseUrl } from './test-db.js';

export default async function setup(): Promise<void> {
  const testUrl = resolveTestDatabaseUrl();
  assertTestDatabaseUrl(testUrl);
  const dbName = databaseNameOf(testUrl);

  // CREATE DATABASE must run from a different database; "postgres" always exists.
  const adminUrl = new URL(testUrl);
  adminUrl.pathname = '/postgres';
  const admin = postgres(adminUrl.toString(), { max: 1 });
  try {
    const existing = await admin`SELECT 1 FROM pg_database WHERE datname = ${dbName}`;
    if (existing.length === 0) {
      // Identifier cannot be a bind parameter; the name is validated to end with _test above.
      await admin.unsafe(`CREATE DATABASE "${dbName.replaceAll('"', '""')}"`);
    }
  } finally {
    await admin.end();
  }

  const client = postgres(testUrl, { max: 1 });
  try {
    await migrate(drizzle(client), { migrationsFolder: './drizzle' });
  } finally {
    await client.end();
  }
}
