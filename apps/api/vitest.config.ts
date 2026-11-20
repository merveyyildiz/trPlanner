import 'dotenv/config';
import { defineConfig } from 'vitest/config';
import { resolveTestDatabaseUrl } from './src/test/test-db.js';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    globalSetup: ['./src/test/global-setup.ts'],
    // Integration suites share one real PostgreSQL and truncate it between tests.
    fileParallelism: false,
    env: {
      NODE_ENV: 'test',
      // Never the dev database: helpers delete every row.
      DATABASE_URL: resolveTestDatabaseUrl(),
    },
  },
});
