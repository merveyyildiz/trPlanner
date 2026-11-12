import { timingSafeEqual } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import type { FastifyBaseLogger } from 'fastify';
import type { UserDto } from '@trplanner/shared';
import { config } from '../../config.js';
import { getDb } from '../../db/client.js';
import type { UserRow } from '../../db/schema.js';
import { uuidv7 } from '../../lib/uuid.js';
import type { Mailer } from '../../mailer/types.js';
import {
  EmailExistsError,
  InvalidCredentialsError,
  ResetCodeExpiredError,
  ResetCodeInvalidError,
  TokenExpiredError,
  TokenInvalidError,
  TokenRevokedError,
  TooManyAttemptsError,
} from './errors.js';
import * as repo from './repository.js';
import {
  generateRefreshToken,
  generateResetCode,
  hashResetCode,
  hashToken,
  signAccessToken,
} from './token.js';

const MAX_RESET_ATTEMPTS = 5;
const MAX_RESETS_PER_HOUR = 5;
const MS_PER_MINUTE = 60_000;
const MS_PER_DAY = 86_400_000;

// OWASP Argon2id minimum: 19 MiB memory, 2 iterations, 1 lane. The library defaults to Argon2id.
const ARGON2_OPTIONS = { memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

export interface AuthResult extends TokenPair {
  user: UserDto;
}

export function toUserDto(user: UserRow): UserDto {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    createdAt: user.createdAt.toISOString(),
  };
}

// Emails are case-insensitive in practice; normalising here keeps the unique index meaningful.
function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function isUniqueViolation(err: unknown): boolean {
  let current: unknown = err;
  for (let depth = 0; depth < 3 && typeof current === 'object' && current !== null; depth += 1) {
    if ((current as { code?: unknown }).code === '23505') return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

// Verified against when the email is unknown so login timing does not reveal account existence.
let dummyHashPromise: Promise<string> | undefined;
function getDummyHash(): Promise<string> {
  dummyHashPromise ??= hash('not-a-real-password', ARGON2_OPTIONS);
  return dummyHashPromise;
}

export async function issueTokenPair(
  db: repo.Db,
  userId: string,
  familyId: string = uuidv7(),
): Promise<TokenPair> {
  const refreshToken = generateRefreshToken();
  await repo.createRefreshToken(db, {
    userId,
    tokenHash: hashToken(refreshToken),
    familyId,
    expiresAt: new Date(Date.now() + config.refreshTokenExpiryDays * MS_PER_DAY),
  });
  const accessToken = await signAccessToken(userId);
  return { accessToken, refreshToken };
}

export async function register(
  email: string,
  password: string,
  displayName: string,
): Promise<AuthResult> {
  const normalized = normalizeEmail(email);
  const passwordHash = await hash(password, ARGON2_OPTIONS);

  try {
    return await getDb().transaction(async (tx) => {
      if (await repo.findUserByEmail(tx, normalized)) throw new EmailExistsError();
      const user = await repo.createUser(tx, { email: normalized, passwordHash, displayName });
      await repo.createUserSyncState(tx, user.id);
      const tokens = await issueTokenPair(tx, user.id);
      return { user: toUserDto(user), ...tokens };
    });
  } catch (err) {
    // Two concurrent registrations can both pass the pre-check; the unique index decides.
    if (isUniqueViolation(err)) throw new EmailExistsError();
    throw err;
  }
}

export async function login(email: string, password: string): Promise<AuthResult> {
  const db = getDb();
  const user = await repo.findUserByEmail(db, normalizeEmail(email));
  const passwordHash = user?.passwordHash ?? (await getDummyHash());
  const valid = await verify(passwordHash, password).catch(() => false);
  if (!user || !valid) throw new InvalidCredentialsError();

  const tokens = await issueTokenPair(db, user.id);
  return { user: toUserDto(user), ...tokens };
}

type RefreshOutcome =
  { kind: 'ok'; tokens: TokenPair } | { kind: 'reuse' } | { kind: 'expired' } | { kind: 'unknown' };

export async function refreshTokens(refreshToken: string): Promise<TokenPair> {
  // The outcome is returned (not thrown) so that family revocation commits instead of
  // being rolled back with the transaction.
  const outcome = await getDb().transaction(async (tx): Promise<RefreshOutcome> => {
    const row = await repo.findRefreshTokenByHash(tx, hashToken(refreshToken));
    if (!row) return { kind: 'unknown' };

    const revokedNow =
      row.revokedAt === null && (await repo.revokeRefreshToken(tx, row.userId, row.id));
    if (!revokedNow) {
      // A rotated or logged-out token was presented again: assume theft, kill the whole family.
      await repo.revokeTokenFamily(tx, row.userId, row.familyId);
      return { kind: 'reuse' };
    }
    if (row.expiresAt.getTime() <= Date.now()) return { kind: 'expired' };

    const tokens = await issueTokenPair(tx, row.userId, row.familyId);
    return { kind: 'ok', tokens };
  });

  switch (outcome.kind) {
    case 'ok':
      return outcome.tokens;
    case 'reuse':
      throw new TokenRevokedError();
    case 'expired':
      throw new TokenExpiredError();
    case 'unknown':
      throw new TokenInvalidError();
    default: {
      const exhaustive: never = outcome;
      return exhaustive;
    }
  }
}

export async function logout(userId: string, refreshToken: string): Promise<void> {
  const db = getDb();
  const row = await repo.findRefreshTokenByHash(db, hashToken(refreshToken));
  // Another user's token is treated like an unknown one: silently ignored.
  if (row && row.userId === userId) {
    await repo.revokeRefreshToken(db, userId, row.id);
  }
}

export async function getMe(userId: string): Promise<UserDto> {
  const user = await repo.findUserById(getDb(), userId);
  // Deleted user with a still-valid JWT.
  if (!user) throw new TokenInvalidError();
  return toUserDto(user);
}

export async function requestPasswordReset(
  email: string,
  mailer: Mailer,
  logger: Pick<FastifyBaseLogger, 'error'>,
): Promise<void> {
  const db = getDb();
  const user = await repo.findUserByEmail(db, normalizeEmail(email));
  if (!user) return;

  const recent = await repo.countRecentPasswordResets(
    db,
    user.id,
    new Date(Date.now() - 60 * MS_PER_MINUTE),
  );
  // Silent cap so the endpoint cannot be used to flood someone's inbox.
  if (recent >= MAX_RESETS_PER_HOUR) return;

  const code = generateResetCode();
  await repo.createPasswordReset(db, {
    userId: user.id,
    codeHash: hashResetCode(code),
    expiresAt: new Date(Date.now() + config.passwordResetExpiryMinutes * MS_PER_MINUTE),
  });

  try {
    await mailer.sendPasswordResetCode(user.email, code);
  } catch (err) {
    // Swallowed on purpose: surfacing a send failure would reveal that the email exists.
    logger.error({ err }, 'failed to send password reset code');
  }
}

type ConfirmOutcome =
  | { kind: 'ok'; user: UserRow; tokens: TokenPair }
  | { kind: 'invalid' }
  | { kind: 'expired' }
  | { kind: 'too_many' };

function codesMatch(expectedHash: string, code: string): boolean {
  const expected = Buffer.from(expectedHash, 'hex');
  const actual = Buffer.from(hashResetCode(code), 'hex');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export async function confirmPasswordReset(
  email: string,
  code: string,
  newPassword: string,
): Promise<AuthResult> {
  const newHash = await hash(newPassword, ARGON2_OPTIONS);

  // Outcome returned instead of thrown so a burned attempt is committed, not rolled back.
  const outcome = await getDb().transaction(async (tx): Promise<ConfirmOutcome> => {
    const user = await repo.findUserByEmail(tx, normalizeEmail(email));
    if (!user) return { kind: 'invalid' };

    const reset = await repo.findLatestPasswordReset(tx, user.id);
    if (!reset || reset.usedAt !== null) return { kind: 'invalid' };
    if (reset.expiresAt.getTime() <= Date.now()) return { kind: 'expired' };

    if (!(await repo.incrementResetAttempts(tx, user.id, reset.id, MAX_RESET_ATTEMPTS))) {
      return { kind: 'too_many' };
    }
    if (!codesMatch(reset.codeHash, code)) return { kind: 'invalid' };

    if (!(await repo.markPasswordResetUsed(tx, user.id, reset.id))) return { kind: 'invalid' };
    await repo.updateUserPassword(tx, user.id, newHash);
    // A reset implies the old credentials may be compromised: sign out everywhere.
    await repo.revokeAllUserTokenFamilies(tx, user.id);
    const tokens = await issueTokenPair(tx, user.id);
    return { kind: 'ok', user, tokens };
  });

  switch (outcome.kind) {
    case 'ok':
      return { user: toUserDto(outcome.user), ...outcome.tokens };
    case 'invalid':
      throw new ResetCodeInvalidError();
    case 'expired':
      throw new ResetCodeExpiredError();
    case 'too_many':
      throw new TooManyAttemptsError();
    default: {
      const exhaustive: never = outcome;
      return exhaustive;
    }
  }
}
