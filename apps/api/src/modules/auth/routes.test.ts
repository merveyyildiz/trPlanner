import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import { getDb } from '../../db/client.js';
import { passwordResets, refreshTokens, userSyncState, users } from '../../db/schema.js';
import type { Mailer } from '../../mailer/types.js';
import { assertConnectedToTestDb } from '../../test/helpers.js';

type App = Awaited<ReturnType<typeof buildApp>>;

const PASSWORD = 'correct-horse-battery';

let app: App;
let capturedCodes: { email: string; code: string }[];

const testMailer: Mailer = {
  sendPasswordResetCode: async (email, code) => {
    capturedCodes.push({ email, code });
  },
};

async function cleanDb(): Promise<void> {
  const db = getDb();
  await assertConnectedToTestDb();
  await db.delete(passwordResets);
  await db.delete(refreshTokens);
  await db.delete(userSyncState);
  await db.delete(users);
}

function post(target: App, url: string, payload: unknown, token?: string) {
  return target.inject({
    method: 'POST',
    url,
    payload: payload as object,
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
}

interface Session {
  email: string;
  accessToken: string;
  refreshToken: string;
  userId: string;
}

async function registerUser(
  email = 'ada@example.com',
  displayName = 'Ada',
  target: App = app,
): Promise<Session> {
  const res = await post(target, '/v1/auth/register', { email, password: PASSWORD, displayName });
  expect(res.statusCode).toBe(201);
  const body = res.json();
  return {
    email,
    accessToken: body.accessToken,
    refreshToken: body.refreshToken,
    userId: body.user.id,
  };
}

beforeAll(async () => {
  capturedCodes = [];
  app = await buildApp({ mailer: testMailer, rateLimitEnabled: false });
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

beforeEach(async () => {
  await cleanDb();
  capturedCodes = [];
});

describe('POST /v1/auth/register', () => {
  it('creates the user and returns the user plus a token pair', async () => {
    const res = await post(app, '/v1/auth/register', {
      email: 'Ada@Example.com',
      password: PASSWORD,
      displayName: 'Ada',
    });

    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.user).toMatchObject({ email: 'ada@example.com', displayName: 'Ada' });
    expect(typeof body.user.id).toBe('string');
    expect(typeof body.user.createdAt).toBe('string');
    expect(body.user).not.toHaveProperty('passwordHash');
    expect(body.user).not.toHaveProperty('password');
    expect(body.accessToken).toBeTruthy();
    expect(body.refreshToken).toBeTruthy();
  });

  it('stores an Argon2id hash, never the plain password, and creates sync state', async () => {
    const session = await registerUser();
    const db = getDb();
    const [row] = await db.select().from(users).where(eq(users.id, session.userId));
    expect(row?.passwordHash).toMatch(/^\$argon2id\$/);
    expect(row?.passwordHash).not.toContain(PASSWORD);
    const sync = await db
      .select()
      .from(userSyncState)
      .where(eq(userSyncState.userId, session.userId));
    expect(sync).toHaveLength(1);
  });

  it('stores the refresh token only as a hash', async () => {
    const session = await registerUser();
    const rows = await getDb().select().from(refreshTokens);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.tokenHash).not.toBe(session.refreshToken);
  });

  it('rejects a duplicate email with 409 AUTH_EMAIL_EXISTS', async () => {
    await registerUser('dup@example.com');
    const res = await post(app, '/v1/auth/register', {
      email: 'dup@example.com',
      password: PASSWORD,
      displayName: 'Other',
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('AUTH_EMAIL_EXISTS');
  });

  it('treats emails case-insensitively when detecting duplicates', async () => {
    await registerUser('dup@example.com');
    const res = await post(app, '/v1/auth/register', {
      email: 'DUP@example.com',
      password: PASSWORD,
      displayName: 'Other',
    });
    expect(res.statusCode).toBe(409);
  });

  it('rejects a password shorter than 8 characters with 400 VALIDATION_FAILED', async () => {
    const res = await post(app, '/v1/auth/register', {
      email: 'short@example.com',
      password: '1234567',
      displayName: 'Ada',
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION_FAILED');
  });

  it('rejects an invalid email with 400 VALIDATION_FAILED', async () => {
    const res = await post(app, '/v1/auth/register', {
      email: 'not-an-email',
      password: PASSWORD,
      displayName: 'Ada',
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION_FAILED');
  });

  it('rejects a missing displayName with 400 VALIDATION_FAILED', async () => {
    const res = await post(app, '/v1/auth/register', {
      email: 'noname@example.com',
      password: PASSWORD,
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION_FAILED');
  });

  it('rejects a displayName longer than 100 characters', async () => {
    const res = await post(app, '/v1/auth/register', {
      email: 'long@example.com',
      password: PASSWORD,
      displayName: 'x'.repeat(101),
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns the standard error shape with a request id', async () => {
    const res = await post(app, '/v1/auth/register', {});
    const body = res.json();
    expect(body.error.code).toBe('VALIDATION_FAILED');
    expect(typeof body.error.message).toBe('string');
    expect(typeof body.error.requestId).toBe('string');
    expect(res.headers['x-request-id']).toBe(body.error.requestId);
  });
});

describe('POST /v1/auth/login', () => {
  it('returns the user and tokens for correct credentials', async () => {
    const session = await registerUser();
    const res = await post(app, '/v1/auth/login', { email: session.email, password: PASSWORD });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.user.id).toBe(session.userId);
    expect(body.accessToken).toBeTruthy();
    expect(body.refreshToken).toBeTruthy();
    expect(body.refreshToken).not.toBe(session.refreshToken);
  });

  it('accepts the email in a different case', async () => {
    const session = await registerUser();
    const res = await post(app, '/v1/auth/login', {
      email: session.email.toUpperCase(),
      password: PASSWORD,
    });
    expect(res.statusCode).toBe(200);
  });

  it('rejects a wrong password with 401 AUTH_INVALID_CREDENTIALS', async () => {
    const session = await registerUser();
    const res = await post(app, '/v1/auth/login', {
      email: session.email,
      password: 'wrong-pass-1',
    });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe('AUTH_INVALID_CREDENTIALS');
  });

  it('gives the identical error for an unknown email (no account enumeration)', async () => {
    const session = await registerUser();
    const wrongPassword = await post(app, '/v1/auth/login', {
      email: session.email,
      password: 'wrong-pass-1',
    });
    const unknownEmail = await post(app, '/v1/auth/login', {
      email: 'nobody@example.com',
      password: PASSWORD,
    });
    expect(unknownEmail.statusCode).toBe(401);
    expect(unknownEmail.json().error.code).toBe('AUTH_INVALID_CREDENTIALS');
    expect(unknownEmail.json().error.message).toBe(wrongPassword.json().error.message);
  });

  it('rejects a malformed body with 400', async () => {
    const res = await post(app, '/v1/auth/login', { email: 'x' });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION_FAILED');
  });
});

describe('POST /v1/auth/refresh', () => {
  it('returns a new token pair and invalidates the old refresh token', async () => {
    const session = await registerUser();
    const res = await post(app, '/v1/auth/refresh', { refreshToken: session.refreshToken });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.accessToken).toBeTruthy();
    expect(body.refreshToken).toBeTruthy();
    expect(body.refreshToken).not.toBe(session.refreshToken);

    const reuse = await post(app, '/v1/auth/refresh', { refreshToken: session.refreshToken });
    expect(reuse.statusCode).toBe(401);
  });

  it('issues an access token that works on /me', async () => {
    const session = await registerUser();
    const res = await post(app, '/v1/auth/refresh', { refreshToken: session.refreshToken });
    const me = await app.inject({
      method: 'GET',
      url: '/v1/auth/me',
      headers: { authorization: `Bearer ${res.json().accessToken}` },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json().user.id).toBe(session.userId);
  });

  it('rejects an unknown refresh token with 401', async () => {
    const res = await post(app, '/v1/auth/refresh', { refreshToken: 'not-a-real-token' });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe('UNAUTHORIZED');
  });

  it('rejects an expired refresh token with 401 AUTH_TOKEN_EXPIRED', async () => {
    const session = await registerUser();
    await getDb()
      .update(refreshTokens)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(refreshTokens.userId, session.userId));
    const res = await post(app, '/v1/auth/refresh', { refreshToken: session.refreshToken });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe('AUTH_TOKEN_EXPIRED');
  });

  it('revokes the whole family when a rotated token is replayed (reuse detection)', async () => {
    const session = await registerUser();
    const tokenA = session.refreshToken;

    const rotated = await post(app, '/v1/auth/refresh', { refreshToken: tokenA });
    expect(rotated.statusCode).toBe(200);
    const tokenB = rotated.json().refreshToken as string;

    const replay = await post(app, '/v1/auth/refresh', { refreshToken: tokenA });
    expect(replay.statusCode).toBe(401);
    expect(replay.json().error.code).toBe('AUTH_TOKEN_REVOKED');

    const afterRevoke = await post(app, '/v1/auth/refresh', { refreshToken: tokenB });
    expect(afterRevoke.statusCode).toBe(401);
  });

  it('does not revoke a different login session when one family is compromised', async () => {
    const first = await registerUser();
    const secondLogin = await post(app, '/v1/auth/login', {
      email: first.email,
      password: PASSWORD,
    });
    const otherDeviceToken = secondLogin.json().refreshToken as string;

    const rotated = await post(app, '/v1/auth/refresh', { refreshToken: first.refreshToken });
    expect(rotated.statusCode).toBe(200);
    await post(app, '/v1/auth/refresh', { refreshToken: first.refreshToken });

    const other = await post(app, '/v1/auth/refresh', { refreshToken: otherDeviceToken });
    expect(other.statusCode).toBe(200);
  });

  it('allows only one of two concurrent refreshes with the same token', async () => {
    const session = await registerUser();
    const [a, b] = await Promise.all([
      post(app, '/v1/auth/refresh', { refreshToken: session.refreshToken }),
      post(app, '/v1/auth/refresh', { refreshToken: session.refreshToken }),
    ]);
    const statuses = [a.statusCode, b.statusCode].sort();
    expect(statuses).toEqual([200, 401]);
  });
});

describe('POST /v1/auth/logout', () => {
  it('returns 204 and the refresh token no longer works', async () => {
    const session = await registerUser();
    const res = await post(
      app,
      '/v1/auth/logout',
      { refreshToken: session.refreshToken },
      session.accessToken,
    );
    expect(res.statusCode).toBe(204);

    const refresh = await post(app, '/v1/auth/refresh', { refreshToken: session.refreshToken });
    expect(refresh.statusCode).toBe(401);
  });

  it('requires an Authorization header', async () => {
    const session = await registerUser();
    const res = await post(app, '/v1/auth/logout', { refreshToken: session.refreshToken });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe('UNAUTHORIZED');
  });

  it("cannot revoke another user's refresh token (silently ignored)", async () => {
    const alice = await registerUser('alice@example.com', 'Alice');
    const bob = await registerUser('bob@example.com', 'Bob');

    const res = await post(
      app,
      '/v1/auth/logout',
      { refreshToken: alice.refreshToken },
      bob.accessToken,
    );
    expect(res.statusCode).toBe(204);

    const aliceRefresh = await post(app, '/v1/auth/refresh', { refreshToken: alice.refreshToken });
    expect(aliceRefresh.statusCode).toBe(200);
  });

  it('is idempotent for an unknown refresh token', async () => {
    const session = await registerUser();
    const res = await post(
      app,
      '/v1/auth/logout',
      { refreshToken: 'unknown-token' },
      session.accessToken,
    );
    expect(res.statusCode).toBe(204);
  });
});

describe('GET /v1/auth/me', () => {
  it('returns the authenticated user', async () => {
    const session = await registerUser();
    const res = await app.inject({
      method: 'GET',
      url: '/v1/auth/me',
      headers: { authorization: `Bearer ${session.accessToken}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().user).toMatchObject({
      id: session.userId,
      email: session.email,
      displayName: 'Ada',
    });
  });

  it('returns 401 without a token', async () => {
    const res = await app.inject({ method: 'GET', url: '/v1/auth/me' });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe('UNAUTHORIZED');
  });

  it('returns 401 for a malformed token', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/v1/auth/me',
      headers: { authorization: 'Bearer garbage.token.value' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('returns 401 for a non-Bearer scheme', async () => {
    const session = await registerUser();
    const res = await app.inject({
      method: 'GET',
      url: '/v1/auth/me',
      headers: { authorization: `Basic ${session.accessToken}` },
    });
    expect(res.statusCode).toBe(401);
  });

  it('rejects an unsigned (alg=none) token', async () => {
    const session = await registerUser();
    const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const forged = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: session.userId })}.`;
    const res = await app.inject({
      method: 'GET',
      url: '/v1/auth/me',
      headers: { authorization: `Bearer ${forged}` },
    });
    expect(res.statusCode).toBe(401);
  });

  it('returns 401 when the user behind a valid token no longer exists', async () => {
    const session = await registerUser();
    await cleanDb();
    const res = await app.inject({
      method: 'GET',
      url: '/v1/auth/me',
      headers: { authorization: `Bearer ${session.accessToken}` },
    });
    expect(res.statusCode).toBe(401);
  });
});

describe('POST /v1/auth/password-reset/request', () => {
  it('returns 202 and mails a 6-digit code for a known email', async () => {
    const session = await registerUser();
    const res = await post(app, '/v1/auth/password-reset/request', { email: session.email });
    expect(res.statusCode).toBe(202);
    expect(capturedCodes).toHaveLength(1);
    expect(capturedCodes[0]?.email).toBe(session.email);
    expect(capturedCodes[0]?.code).toMatch(/^\d{6}$/);
  });

  it('returns the same 202 and sends nothing for an unknown email', async () => {
    const res = await post(app, '/v1/auth/password-reset/request', {
      email: 'ghost@example.com',
    });
    expect(res.statusCode).toBe(202);
    expect(res.body).toBe('');
    expect(capturedCodes).toHaveLength(0);
  });

  it('stores only a hash of the code', async () => {
    const session = await registerUser();
    await post(app, '/v1/auth/password-reset/request', { email: session.email });
    const rows = await getDb().select().from(passwordResets);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.codeHash).not.toBe(capturedCodes[0]?.code);
  });

  it('returns 202 even when the mailer throws (no existence leak)', async () => {
    const failingApp = await buildApp({
      rateLimitEnabled: false,
      mailer: {
        sendPasswordResetCode: async () => {
          throw new Error('smtp down');
        },
      },
    });
    try {
      const session = await registerUser('mailfail@example.com');
      const res = await post(failingApp, '/v1/auth/password-reset/request', {
        email: session.email,
      });
      expect(res.statusCode).toBe(202);
    } finally {
      await failingApp.close();
    }
  });

  it('silently stops sending after 5 requests within an hour', async () => {
    const session = await registerUser();
    for (let i = 0; i < 7; i += 1) {
      const res = await post(app, '/v1/auth/password-reset/request', { email: session.email });
      expect(res.statusCode).toBe(202);
    }
    expect(capturedCodes).toHaveLength(5);
  });

  it('rejects an invalid email body with 400', async () => {
    const res = await post(app, '/v1/auth/password-reset/request', { email: 'nope' });
    expect(res.statusCode).toBe(400);
  });
});

describe('POST /v1/auth/password-reset/confirm', () => {
  async function requestCode(email: string): Promise<string> {
    await post(app, '/v1/auth/password-reset/request', { email });
    const last = capturedCodes.at(-1);
    if (!last) throw new Error('no code captured');
    return last.code;
  }

  function wrongCodeFor(code: string): string {
    return code === '000000' ? '111111' : '000000';
  }

  it('sets the new password, returns new tokens and revokes every refresh family', async () => {
    const session = await registerUser();
    const secondLogin = await post(app, '/v1/auth/login', {
      email: session.email,
      password: PASSWORD,
    });
    const otherDeviceToken = secondLogin.json().refreshToken as string;
    const code = await requestCode(session.email);

    const res = await post(app, '/v1/auth/password-reset/confirm', {
      email: session.email,
      code,
      newPassword: 'brand-new-password',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.user.id).toBe(session.userId);
    expect(body.accessToken).toBeTruthy();

    for (const token of [session.refreshToken, otherDeviceToken]) {
      const refresh = await post(app, '/v1/auth/refresh', { refreshToken: token });
      expect(refresh.statusCode).toBe(401);
    }

    const newRefresh = await post(app, '/v1/auth/refresh', { refreshToken: body.refreshToken });
    expect(newRefresh.statusCode).toBe(200);

    const oldLogin = await post(app, '/v1/auth/login', {
      email: session.email,
      password: PASSWORD,
    });
    expect(oldLogin.statusCode).toBe(401);
    const newLogin = await post(app, '/v1/auth/login', {
      email: session.email,
      password: 'brand-new-password',
    });
    expect(newLogin.statusCode).toBe(200);
  });

  it('rejects a wrong code with 401 AUTH_RESET_CODE_INVALID', async () => {
    const session = await registerUser();
    const code = await requestCode(session.email);
    const res = await post(app, '/v1/auth/password-reset/confirm', {
      email: session.email,
      code: wrongCodeFor(code),
      newPassword: 'brand-new-password',
    });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe('AUTH_RESET_CODE_INVALID');

    const login = await post(app, '/v1/auth/login', { email: session.email, password: PASSWORD });
    expect(login.statusCode).toBe(200);
  });

  it('rejects a code for an unknown email with the same AUTH_RESET_CODE_INVALID', async () => {
    const res = await post(app, '/v1/auth/password-reset/confirm', {
      email: 'ghost@example.com',
      code: '123456',
      newPassword: 'brand-new-password',
    });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe('AUTH_RESET_CODE_INVALID');
  });

  it('rejects a code that is not 6 digits with 400', async () => {
    const session = await registerUser();
    const res = await post(app, '/v1/auth/password-reset/confirm', {
      email: session.email,
      code: '12345',
      newPassword: 'brand-new-password',
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION_FAILED');
  });

  it('rejects a too-short new password with 400', async () => {
    const session = await registerUser();
    const code = await requestCode(session.email);
    const res = await post(app, '/v1/auth/password-reset/confirm', {
      email: session.email,
      code,
      newPassword: 'short',
    });
    expect(res.statusCode).toBe(400);
  });

  it('makes a code single-use', async () => {
    const session = await registerUser();
    const code = await requestCode(session.email);
    const first = await post(app, '/v1/auth/password-reset/confirm', {
      email: session.email,
      code,
      newPassword: 'brand-new-password',
    });
    expect(first.statusCode).toBe(200);

    const second = await post(app, '/v1/auth/password-reset/confirm', {
      email: session.email,
      code,
      newPassword: 'another-new-password',
    });
    expect(second.statusCode).toBe(401);
    expect(second.json().error.code).toBe('AUTH_RESET_CODE_INVALID');
  });

  it('rejects an expired code with 401 AUTH_RESET_CODE_EXPIRED', async () => {
    const session = await registerUser();
    const code = await requestCode(session.email);
    // Backdating the row is the deterministic alternative to waiting out the real expiry.
    await getDb()
      .update(passwordResets)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(passwordResets.userId, session.userId));

    const res = await post(app, '/v1/auth/password-reset/confirm', {
      email: session.email,
      code,
      newPassword: 'brand-new-password',
    });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe('AUTH_RESET_CODE_EXPIRED');
  });

  it('only honours the latest code when a new one is requested', async () => {
    const session = await registerUser();
    const oldCode = await requestCode(session.email);
    const newCode = await requestCode(session.email);
    if (oldCode === newCode) return; // 1-in-a-million collision; the assertion below would be meaningless.

    const stale = await post(app, '/v1/auth/password-reset/confirm', {
      email: session.email,
      code: oldCode,
      newPassword: 'brand-new-password',
    });
    expect(stale.statusCode).toBe(401);

    const fresh = await post(app, '/v1/auth/password-reset/confirm', {
      email: session.email,
      code: newCode,
      newPassword: 'brand-new-password',
    });
    expect(fresh.statusCode).toBe(200);
  });

  it('locks out after 5 wrong codes: the 6th attempt fails with AUTH_RESET_TOO_MANY_ATTEMPTS', async () => {
    const session = await registerUser();
    const code = await requestCode(session.email);
    const wrong = wrongCodeFor(code);

    for (let i = 0; i < 5; i += 1) {
      const res = await post(app, '/v1/auth/password-reset/confirm', {
        email: session.email,
        code: wrong,
        newPassword: 'brand-new-password',
      });
      expect(res.statusCode).toBe(401);
      expect(res.json().error.code).toBe('AUTH_RESET_CODE_INVALID');
    }

    const sixth = await post(app, '/v1/auth/password-reset/confirm', {
      email: session.email,
      code: wrong,
      newPassword: 'brand-new-password',
    });
    expect(sixth.statusCode).toBe(429);
    expect(sixth.json().error.code).toBe('AUTH_RESET_TOO_MANY_ATTEMPTS');

    // Even the correct code is refused once the budget is spent.
    const correct = await post(app, '/v1/auth/password-reset/confirm', {
      email: session.email,
      code,
      newPassword: 'brand-new-password',
    });
    expect(correct.statusCode).toBe(429);
  });
});

describe('rate limiting', () => {
  let limitedApp: App;

  beforeAll(async () => {
    limitedApp = await buildApp({ mailer: testMailer });
    await limitedApp.ready();
  });

  afterAll(async () => {
    await limitedApp.close();
  });

  it('returns 429 RATE_LIMITED on the 6th login attempt within a minute', async () => {
    const statuses: number[] = [];
    let last: Awaited<ReturnType<typeof post>> | undefined;
    for (let i = 0; i < 6; i += 1) {
      last = await post(limitedApp, '/v1/auth/login', {
        email: 'nobody@example.com',
        password: 'whatever-pass',
      });
      statuses.push(last.statusCode);
    }
    expect(statuses.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
    expect(statuses[5]).toBe(429);
    expect(last?.json().error.code).toBe('RATE_LIMITED');
  });

  it('limits registration to 3 per minute', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      const res = await post(limitedApp, '/v1/auth/register', {
        email: `limit${i}@example.com`,
        password: PASSWORD,
        displayName: 'Limit',
      });
      statuses.push(res.statusCode);
    }
    expect(statuses).toEqual([201, 201, 201, 429]);
  });
});
