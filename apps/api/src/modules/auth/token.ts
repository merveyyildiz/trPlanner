import { createHash, createHmac, randomBytes, randomInt } from 'node:crypto';
import { SignJWT, jwtVerify, errors as joseErrors } from 'jose';
import { config } from '../../config.js';
import { TokenExpiredError, TokenInvalidError } from './errors.js';

const secretKey = new TextEncoder().encode(config.jwtSecret);
const ALGORITHM = 'HS256';

export async function signAccessToken(userId: string): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: ALGORITHM })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(`${config.jwtExpirySeconds}s`)
    .sign(secretKey);
}

export async function verifyAccessToken(token: string): Promise<{ sub: string }> {
  try {
    // Pin the algorithm so a token with alg=none or a different alg is rejected.
    const { payload } = await jwtVerify(token, secretKey, { algorithms: [ALGORITHM] });
    if (typeof payload.sub !== 'string' || payload.sub.length === 0) {
      throw new TokenInvalidError();
    }
    return { sub: payload.sub };
  } catch (err) {
    if (err instanceof TokenInvalidError) throw err;
    if (err instanceof joseErrors.JWTExpired) throw new TokenExpiredError();
    throw new TokenInvalidError();
  }
}

export function generateRefreshToken(): string {
  return randomBytes(32).toString('base64url');
}

// SHA-256 is sufficient for high-entropy random tokens (no need for a slow KDF).
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

// randomInt is uniform (no modulo bias) and uses the CSPRNG.
export function generateResetCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, '0');
}

// A plain SHA-256 of a 6-digit code is brute-forceable offline from a DB leak, so it is
// HMAC'd with the server secret. Attempt limits cover online guessing.
export function hashResetCode(code: string): string {
  return createHmac('sha256', config.jwtSecret).update(code).digest('hex');
}
