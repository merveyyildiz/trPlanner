const DEFAULT_DEV_URL = 'postgres://trplanner:trplanner_dev@localhost:5432/trplanner';
const TEST_DB_NAME = 'trplanner_test';

export function databaseNameOf(url: string): string {
  return decodeURIComponent(new URL(url).pathname.replace(/^\//, ''));
}

// Last line of defence: tests delete every row, so they must never see a non-test database.
export function assertTestDatabaseName(name: string): void {
  if (!name.endsWith('_test')) {
    throw new Error(
      `Refusing to run tests against database "${name}": its name must end with "_test". ` +
        'Test helpers delete all rows; point TEST_DATABASE_URL at a dedicated test database.',
    );
  }
}

export function assertTestDatabaseUrl(url: string): void {
  assertTestDatabaseName(databaseNameOf(url));
}

// TEST_DATABASE_URL wins; otherwise reuse the dev server/credentials with the database swapped.
export function resolveTestDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const explicit = env['TEST_DATABASE_URL'];
  if (explicit) {
    assertTestDatabaseUrl(explicit);
    return explicit;
  }
  const url = new URL(env['DATABASE_URL'] ?? DEFAULT_DEV_URL);
  url.pathname = `/${TEST_DB_NAME}`;
  return url.toString();
}
