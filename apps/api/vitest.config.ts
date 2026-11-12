import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    // Integration suites share one real PostgreSQL and truncate it between tests.
    fileParallelism: false,
    env: {
      NODE_ENV: 'test',
    },
  },
});
