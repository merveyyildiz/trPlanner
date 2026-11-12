import type { ApiError } from '@/api/client';

import { authErrorMessage, type AuthAction } from '../auth-errors';

const DEFAULT_MESSAGE = 'Something went wrong on our side. Try again in a moment.';

function errorWith(code: ApiError['code']): ApiError {
  return { code, message: 'server message that must not leak into the UI', status: 400 };
}

describe('authErrorMessage', () => {
  const cases: [ApiError['code'], string][] = [
    ['AUTH_INVALID_CREDENTIALS', 'Invalid email or password.'],
    ['AUTH_EMAIL_EXISTS', 'An account with this email already exists.'],
    ['AUTH_RESET_CODE_INVALID', 'That code is not correct. Check it and try again.'],
    ['AUTH_RESET_CODE_EXPIRED', 'That code has expired. Request a new one.'],
    ['AUTH_RESET_TOO_MANY_ATTEMPTS', 'Too many incorrect attempts. Request a new code.'],
    ['RATE_LIMITED', 'Too many attempts. Wait a minute and try again.'],
    ['VALIDATION_FAILED', 'Some of the details are not valid. Check them and try again.'],
  ];

  it.each(cases)('maps %s to a human-readable message', (code, expected) => {
    expect(authErrorMessage(errorWith(code), 'login')).toBe(expected);
  });

  it('never exposes the raw server message', () => {
    for (const [code] of cases) {
      expect(authErrorMessage(errorWith(code), 'register')).not.toContain('server message');
    }
  });

  it('tells the user they are offline on a network error, with login-specific wording', () => {
    const error: ApiError = { code: 'NETWORK_ERROR', message: 'x', status: 0 };
    expect(authErrorMessage(error, 'login')).toBe(
      'You appear to be offline. Connect to the internet to log in.',
    );
    for (const action of ['register', 'requestReset', 'confirmReset'] satisfies AuthAction[]) {
      expect(authErrorMessage(error, action)).toBe(
        'You appear to be offline. Connect to the internet and try again.',
      );
    }
  });

  it('falls back to a generic message for unknown or unmapped codes', () => {
    expect(authErrorMessage(errorWith('UNKNOWN'), 'login')).toBe(DEFAULT_MESSAGE);
    expect(authErrorMessage(errorWith('INTERNAL'), 'login')).toBe(DEFAULT_MESSAGE);
    expect(authErrorMessage(errorWith('SOMETHING_NEW' as ApiError['code']), 'login')).toBe(
      DEFAULT_MESSAGE,
    );
  });
});
