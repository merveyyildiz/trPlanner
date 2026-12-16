import { ErrorCode } from '@trplanner/shared';

import type { ApiError } from '@/api/client';

export type AuthAction = 'login' | 'register' | 'requestReset' | 'confirmReset';

export function authErrorMessage(error: ApiError, action: AuthAction): string {
  switch (error.code) {
    case ErrorCode.AUTH_INVALID_CREDENTIALS:
      return 'E-posta veya şifre hatalı.';
    case ErrorCode.AUTH_EMAIL_EXISTS:
      return 'Bu e-posta ile zaten bir hesap var.';
    case ErrorCode.AUTH_RESET_CODE_INVALID:
      return 'Kod doğru değil. Kontrol edip tekrar dene.';
    case ErrorCode.AUTH_RESET_CODE_EXPIRED:
      return 'Kodun süresi doldu. Yeni bir kod iste.';
    case ErrorCode.AUTH_RESET_TOO_MANY_ATTEMPTS:
      return 'Çok fazla hatalı deneme yaptın. Yeni bir kod iste.';
    case ErrorCode.RATE_LIMITED:
      return 'Çok fazla deneme yaptın. Bir dakika bekleyip tekrar dene.';
    case ErrorCode.VALIDATION_FAILED:
      return 'Bazı bilgiler geçerli değil. Kontrol edip tekrar dene.';
    case 'NETWORK_ERROR':
      return action === 'login'
        ? 'Çevrimdışı görünüyorsun. Giriş yapmak için internete bağlan.'
        : 'Çevrimdışı görünüyorsun. İnternete bağlanıp tekrar dene.';
    default:
      return 'Bizim tarafımızda bir sorun oluştu. Biraz sonra tekrar dene.';
  }
}
