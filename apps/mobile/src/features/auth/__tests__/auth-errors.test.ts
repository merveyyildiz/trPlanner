import type { ApiError } from '@/api/client';

import { authErrorMessage, type AuthAction } from '../auth-errors';

const DEFAULT_MESSAGE = 'Bizim tarafımızda bir sorun oluştu. Biraz sonra tekrar dene.';

function errorWith(code: ApiError['code']): ApiError {
  return { code, message: 'server message that must not leak into the UI', status: 400 };
}

describe('authErrorMessage', () => {
  const cases: [ApiError['code'], string][] = [
    ['AUTH_INVALID_CREDENTIALS', 'E-posta veya şifre hatalı.'],
    ['AUTH_EMAIL_EXISTS', 'Bu e-posta ile zaten bir hesap var.'],
    ['AUTH_RESET_CODE_INVALID', 'Kod doğru değil. Kontrol edip tekrar dene.'],
    ['AUTH_RESET_CODE_EXPIRED', 'Kodun süresi doldu. Yeni bir kod iste.'],
    ['AUTH_RESET_TOO_MANY_ATTEMPTS', 'Çok fazla hatalı deneme yaptın. Yeni bir kod iste.'],
    ['RATE_LIMITED', 'Çok fazla deneme yaptın. Bir dakika bekleyip tekrar dene.'],
    ['VALIDATION_FAILED', 'Bazı bilgiler geçerli değil. Kontrol edip tekrar dene.'],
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
      'Çevrimdışı görünüyorsun. Giriş yapmak için internete bağlan.',
    );
    for (const action of ['register', 'requestReset', 'confirmReset'] satisfies AuthAction[]) {
      expect(authErrorMessage(error, action)).toBe(
        'Çevrimdışı görünüyorsun. İnternete bağlanıp tekrar dene.',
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
