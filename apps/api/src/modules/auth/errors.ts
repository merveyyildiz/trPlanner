import { ErrorCode } from '@trplanner/shared';
import { DomainError } from '../../lib/errors.js';

export { DomainError } from '../../lib/errors.js';

export class InvalidCredentialsError extends DomainError {
  constructor() {
    super(ErrorCode.AUTH_INVALID_CREDENTIALS, 401, 'Invalid email or password');
  }
}

export class EmailExistsError extends DomainError {
  constructor() {
    super(ErrorCode.AUTH_EMAIL_EXISTS, 409, 'An account with this email already exists');
  }
}

export class TokenExpiredError extends DomainError {
  constructor() {
    super(ErrorCode.AUTH_TOKEN_EXPIRED, 401, 'Token has expired');
  }
}

export class TokenRevokedError extends DomainError {
  constructor() {
    super(ErrorCode.AUTH_TOKEN_REVOKED, 401, 'Token has been revoked');
  }
}

// Malformed, wrongly signed or unknown token.
export class TokenInvalidError extends DomainError {
  constructor() {
    super(ErrorCode.UNAUTHORIZED, 401, 'Authentication required');
  }
}

export class ResetCodeInvalidError extends DomainError {
  constructor() {
    super(ErrorCode.AUTH_RESET_CODE_INVALID, 401, 'Invalid reset code');
  }
}

export class ResetCodeExpiredError extends DomainError {
  constructor() {
    super(ErrorCode.AUTH_RESET_CODE_EXPIRED, 401, 'Reset code has expired');
  }
}

export class TooManyAttemptsError extends DomainError {
  constructor() {
    super(ErrorCode.AUTH_RESET_TOO_MANY_ATTEMPTS, 429, 'Too many attempts; request a new code');
  }
}
