import { describe, expect, it } from 'vitest';
import {
  assertTestDatabaseName,
  assertTestDatabaseUrl,
  resolveTestDatabaseUrl,
} from './test-db.js';

describe('test database guard', () => {
  it('refuses the dev database', () => {
    expect(() => assertTestDatabaseName('trplanner')).toThrow(/must end with "_test"/);
    expect(() => assertTestDatabaseUrl('postgres://trplanner:x@localhost:5432/trplanner')).toThrow(
      /Refusing/,
    );
  });

  it('accepts a *_test database', () => {
    expect(() => assertTestDatabaseName('trplanner_test')).not.toThrow();
  });

  it('derives trplanner_test from the dev URL', () => {
    const url = resolveTestDatabaseUrl({
      DATABASE_URL: 'postgres://trplanner:pw@localhost:5432/trplanner',
    });
    expect(url).toBe('postgres://trplanner:pw@localhost:5432/trplanner_test');
  });

  it('rejects a TEST_DATABASE_URL pointing at the dev database', () => {
    expect(() =>
      resolveTestDatabaseUrl({ TEST_DATABASE_URL: 'postgres://u:p@localhost:5432/trplanner' }),
    ).toThrow(/Refusing/);
  });

  it('client refuses to connect to a non-test database in test mode', async () => {
    const original = process.env['DATABASE_URL'];
    process.env['DATABASE_URL'] = 'postgres://trplanner:x@localhost:5432/trplanner';
    try {
      const { vi } = await import('vitest');
      vi.resetModules();
      const { getDb } = await import('../db/client.js');
      expect(() => getDb()).toThrow(/Refusing to connect/);
    } finally {
      process.env['DATABASE_URL'] = original;
    }
  });
});
