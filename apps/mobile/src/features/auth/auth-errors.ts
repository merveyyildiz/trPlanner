import { ErrorCode } from '@trplanner/shared';

import type { ApiError } from '@/api/client';

export type AuthAction = 'login' | 'register' | 'requestReset' | 'confirmReset';

export function authErrorMessage(error: ApiError, action: AuthAction): string {
  switch (error.code) {
    case ErrorCode.AUTH_INVALID_CREDENTIALS:
      return 'Invalid email or password.';
    case ErrorCode.AUTH_EMAIL_EXISTS:
      return 'An account with this email already exists.';
    case ErrorCode.AUTH_RESET_CODE_INVALID:
      return 'That code is not correct. Check it and try again.';
    case ErrorCode.AUTH_RESET_CODE_EXPIRED:
      return 'That code has expired. Request a new one.';
    case ErrorCode.AUTH_RESET_TOO_MANY_ATTEMPTS:
      return 'Too many incorrect attempts. Request a new code.';
    case ErrorCode.RATE_LIMITED:
      return 'Too many attempts. Wait a minute and try again.';
    case ErrorCode.VALIDATION_FAILED:
      return 'Some of the details are not valid. Check them and try again.';
    case 'NETWORK_ERROR':
      return action === 'login'
        ? 'You appear to be offline. Connect to the internet to log in.'
        : 'You appear to be offline. Connect to the internet and try again.';
    default:
      return 'Something went wrong on our side. Try again in a moment.';
  }
}
