import { describe, it, expect } from 'vitest';
import { buildApp } from '../../app.js';

describe('GET /v1/health', () => {
  it('returns a health response with version', async () => {
    const app = await buildApp();
    const response = await app.inject({
      method: 'GET',
      url: '/v1/health',
    });

    const body = response.json();
    expect(body.version).toBe('v1');
    expect([200, 503]).toContain(response.statusCode);

    if (response.statusCode === 200) {
      expect(body.status).toBe('ok');
      expect(body.db).toBe('ok');
    } else {
      expect(body.status).toBe('degraded');
      expect(body.db).toBe('error');
    }

    await app.close();
  });
});
