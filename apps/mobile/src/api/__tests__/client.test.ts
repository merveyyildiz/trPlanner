import { apiClient, setSessionExpiredHandler } from '../client';
import * as tokenStore from '../token-store';

// In-memory stand-in for the keystore; the real wrapper is exercised separately by platform.
jest.mock('../token-store', () => {
  const store = new Map<string, string>();
  return {
    getAccessToken: jest.fn(async () => store.get('access') ?? null),
    setAccessToken: jest.fn(async (value: string) => {
      store.set('access', value);
    }),
    getRefreshToken: jest.fn(async () => store.get('refresh') ?? null),
    setRefreshToken: jest.fn(async (value: string) => {
      store.set('refresh', value);
    }),
    clearAll: jest.fn(async () => {
      store.clear();
    }),
  };
});

interface FakeResponse {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
  text: () => Promise<string>;
}

function fakeResponse(status: number, body?: unknown): FakeResponse {
  const text = body === undefined ? '' : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => JSON.parse(text),
    text: async () => text,
  };
}

const fetchMock = jest.fn<Promise<FakeResponse>, [string, RequestInit | undefined]>();

function authHeader(init: RequestInit | undefined): string | undefined {
  const headers = init?.headers as Record<string, string> | undefined;
  return headers?.Authorization;
}

function refreshCalls(): number {
  return fetchMock.mock.calls.filter(([url]) => url.endsWith('/v1/auth/refresh')).length;
}

const refreshedTokens = { accessToken: 'new-access', refreshToken: 'new-refresh' };

async function seedSession(): Promise<void> {
  await tokenStore.setAccessToken('old-access');
  await tokenStore.setRefreshToken('old-refresh');
}

beforeEach(async () => {
  fetchMock.mockReset();
  (global as unknown as { fetch: unknown }).fetch = fetchMock;
  await tokenStore.clearAll();
  jest.clearAllMocks();
  setSessionExpiredHandler(null);
});

describe('apiClient basic requests', () => {
  it('returns { data } for a successful response', async () => {
    fetchMock.mockResolvedValueOnce(fakeResponse(200, { status: 'ok' }));
    const result = await apiClient.get<{ status: string }>('/health');
    expect(result).toEqual({ data: { status: 'ok' } });
    expect(fetchMock.mock.calls[0]?.[0]).toMatch(/\/v1\/health$/);
  });

  it('sends the JSON body for POST requests', async () => {
    fetchMock.mockResolvedValueOnce(fakeResponse(200, { ok: true }));
    await apiClient.post('/auth/login', { email: 'a@b.co', password: 'pw' });
    const init = fetchMock.mock.calls[0]?.[1];
    expect(init?.method).toBe('POST');
    expect(JSON.parse(init?.body as string)).toEqual({ email: 'a@b.co', password: 'pw' });
  });

  it('returns { data: undefined } for an empty 204/202 body', async () => {
    fetchMock.mockResolvedValueOnce(fakeResponse(202));
    const result = await apiClient.post('/auth/password-reset/request', { email: 'a@b.co' });
    expect(result).toEqual({ data: undefined });
  });

  it('returns { error } with the shared error shape for an API error', async () => {
    fetchMock.mockResolvedValueOnce(
      fakeResponse(401, {
        error: {
          code: 'AUTH_INVALID_CREDENTIALS',
          message: 'Invalid email or password',
          requestId: 'r1',
        },
      }),
    );
    const result = await apiClient.post('/auth/login', { email: 'a@b.co', password: 'pw' });
    expect(result).toEqual({
      error: {
        code: 'AUTH_INVALID_CREDENTIALS',
        message: 'Invalid email or password',
        status: 401,
        details: undefined,
      },
    });
  });

  it('keeps validation details on the error', async () => {
    const details = [{ path: 'email', issue: 'Invalid email' }];
    fetchMock.mockResolvedValueOnce(
      fakeResponse(400, {
        error: { code: 'VALIDATION_FAILED', message: 'Validation failed', requestId: 'r', details },
      }),
    );
    const result = await apiClient.post('/auth/register', {});
    expect(result).toMatchObject({ error: { code: 'VALIDATION_FAILED', status: 400, details } });
  });

  it('maps a non-JSON error body to an UNKNOWN error with the HTTP status', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 502,
      json: async () => {
        throw new SyntaxError('not json');
      },
      text: async () => '<html>Bad gateway</html>',
    });
    const result = await apiClient.get('/health');
    expect(result).toMatchObject({ error: { code: 'UNKNOWN', status: 502 } });
  });

  it('maps a thrown fetch (offline) to NETWORK_ERROR with status 0', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
    const result = await apiClient.get('/health');
    expect(result).toMatchObject({ error: { code: 'NETWORK_ERROR', status: 0 } });
  });

  it('does not attach or refresh tokens on unauthenticated calls, even on 401', async () => {
    await seedSession();
    fetchMock.mockResolvedValueOnce(
      fakeResponse(401, {
        error: { code: 'AUTH_INVALID_CREDENTIALS', message: 'no', requestId: 'r' },
      }),
    );
    await apiClient.post('/auth/login', { email: 'a@b.co', password: 'pw' });
    expect(authHeader(fetchMock.mock.calls[0]?.[1])).toBeUndefined();
    expect(refreshCalls()).toBe(0);
  });
});

describe('apiClient authenticated requests and token refresh', () => {
  it('attaches the stored access token as a Bearer header', async () => {
    await seedSession();
    fetchMock.mockResolvedValueOnce(fakeResponse(200, { user: {} }));
    await apiClient.getAuth('/auth/me');
    expect(authHeader(fetchMock.mock.calls[0]?.[1])).toBe('Bearer old-access');
  });

  it('refreshes on 401, stores the rotated tokens and retries the original request', async () => {
    await seedSession();
    fetchMock.mockImplementation(async (url, init) => {
      if (url.endsWith('/v1/auth/refresh')) return fakeResponse(200, refreshedTokens);
      return authHeader(init) === 'Bearer new-access'
        ? fakeResponse(200, { user: { id: 'u1' } })
        : fakeResponse(401, { error: { code: 'UNAUTHORIZED', message: 'x', requestId: 'r' } });
    });

    const result = await apiClient.getAuth<{ user: { id: string } }>('/auth/me');

    expect(result).toEqual({ data: { user: { id: 'u1' } } });
    expect(refreshCalls()).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(await tokenStore.getAccessToken()).toBe('new-access');
    expect(await tokenStore.getRefreshToken()).toBe('new-refresh');
    const refreshInit = fetchMock.mock.calls.find(([url]) => url.endsWith('/auth/refresh'))?.[1];
    expect(JSON.parse(refreshInit?.body as string)).toEqual({ refreshToken: 'old-refresh' });
  });

  it('re-evaluates a body factory on retry so it can use the rotated token', async () => {
    await seedSession();
    const factory = jest.fn(async () => ({ refreshToken: await tokenStore.getRefreshToken() }));
    fetchMock.mockImplementation(async (url, init) => {
      if (url.endsWith('/v1/auth/refresh')) return fakeResponse(200, refreshedTokens);
      return authHeader(init) === 'Bearer new-access'
        ? fakeResponse(204)
        : fakeResponse(401, { error: { code: 'UNAUTHORIZED', message: 'x', requestId: 'r' } });
    });

    await apiClient.postAuth('/auth/logout', factory);

    expect(factory).toHaveBeenCalledTimes(2);
    const retryBody = fetchMock.mock.calls.at(-1)?.[1]?.body as string;
    expect(JSON.parse(retryBody)).toEqual({ refreshToken: 'new-refresh' });
  });

  it('single-flight: two concurrent 401s trigger exactly one refresh call', async () => {
    await seedSession();
    fetchMock.mockImplementation(async (url, init) => {
      if (url.endsWith('/v1/auth/refresh')) {
        // Yield so both 401 handlers are waiting on the same in-flight refresh.
        await new Promise((resolve) => setTimeout(resolve, 10));
        return fakeResponse(200, refreshedTokens);
      }
      return authHeader(init) === 'Bearer new-access'
        ? fakeResponse(200, { ok: true })
        : fakeResponse(401, { error: { code: 'UNAUTHORIZED', message: 'x', requestId: 'r' } });
    });

    const [a, b] = await Promise.all([apiClient.getAuth('/auth/me'), apiClient.getAuth('/trips')]);

    expect(a).toEqual({ data: { ok: true } });
    expect(b).toEqual({ data: { ok: true } });
    expect(refreshCalls()).toBe(1);
  });

  it('allows a new refresh after the previous one settled', async () => {
    await seedSession();
    // The server only accepts the token it issued last; the seeded one is already stale.
    let accepted = 'server-issued-0';
    let issued = 0;
    fetchMock.mockImplementation(async (url, init) => {
      if (url.endsWith('/v1/auth/refresh')) {
        issued += 1;
        accepted = `server-issued-${issued}`;
        return fakeResponse(200, { accessToken: accepted, refreshToken: `refresh-${issued}` });
      }
      return authHeader(init) === `Bearer ${accepted}`
        ? fakeResponse(200, { ok: true })
        : fakeResponse(401, { error: { code: 'UNAUTHORIZED', message: 'x', requestId: 'r' } });
    });

    await apiClient.getAuth('/auth/me');
    // The access token expires server-side again after the first refresh.
    accepted = 'server-issued-expired-later';
    await apiClient.getAuth('/auth/me');

    expect(refreshCalls()).toBe(2);
  });

  it('clears the session, notifies the app and returns the 401 when refresh is rejected', async () => {
    await seedSession();
    const onExpired = jest.fn();
    setSessionExpiredHandler(onExpired);
    fetchMock.mockImplementation(async (url) =>
      url.endsWith('/v1/auth/refresh')
        ? fakeResponse(401, { error: { code: 'AUTH_TOKEN_REVOKED', message: 'x', requestId: 'r' } })
        : fakeResponse(401, { error: { code: 'UNAUTHORIZED', message: 'x', requestId: 'r' } }),
    );

    const result = await apiClient.getAuth('/auth/me');

    expect(result).toMatchObject({ error: { status: 401 } });
    expect(onExpired).toHaveBeenCalledTimes(1);
    expect(await tokenStore.getAccessToken()).toBeNull();
    expect(await tokenStore.getRefreshToken()).toBeNull();
  });

  it('keeps the session and reports NETWORK_ERROR when the refresh call is unreachable', async () => {
    await seedSession();
    const onExpired = jest.fn();
    setSessionExpiredHandler(onExpired);
    fetchMock.mockImplementation(async (url) => {
      if (url.endsWith('/v1/auth/refresh')) throw new TypeError('Network request failed');
      return fakeResponse(401, { error: { code: 'UNAUTHORIZED', message: 'x', requestId: 'r' } });
    });

    const result = await apiClient.getAuth('/auth/me');

    expect(result).toMatchObject({ error: { code: 'NETWORK_ERROR', status: 0 } });
    expect(onExpired).not.toHaveBeenCalled();
    expect(await tokenStore.getRefreshToken()).toBe('old-refresh');
  });

  it('keeps the session when the refresh endpoint returns 5xx', async () => {
    await seedSession();
    const onExpired = jest.fn();
    setSessionExpiredHandler(onExpired);
    fetchMock.mockImplementation(async (url) =>
      url.endsWith('/v1/auth/refresh')
        ? fakeResponse(503, { error: { code: 'INTERNAL', message: 'x', requestId: 'r' } })
        : fakeResponse(401, { error: { code: 'UNAUTHORIZED', message: 'x', requestId: 'r' } }),
    );

    const result = await apiClient.getAuth('/auth/me');

    expect(result).toMatchObject({ error: { code: 'NETWORK_ERROR' } });
    expect(onExpired).not.toHaveBeenCalled();
    expect(await tokenStore.getRefreshToken()).toBe('old-refresh');
  });

  it('treats a missing refresh token as a rejected session without calling the server', async () => {
    await tokenStore.setAccessToken('old-access');
    fetchMock.mockResolvedValue(
      fakeResponse(401, { error: { code: 'UNAUTHORIZED', message: 'x', requestId: 'r' } }),
    );

    const result = await apiClient.getAuth('/auth/me');

    expect(result).toMatchObject({ error: { status: 401 } });
    expect(refreshCalls()).toBe(0);
  });
});
