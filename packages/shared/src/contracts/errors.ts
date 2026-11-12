import { z } from 'zod';

export const ErrorCode = {
  AUTH_INVALID_CREDENTIALS: 'AUTH_INVALID_CREDENTIALS',
  AUTH_EMAIL_EXISTS: 'AUTH_EMAIL_EXISTS',
  AUTH_TOKEN_EXPIRED: 'AUTH_TOKEN_EXPIRED',
  AUTH_TOKEN_REVOKED: 'AUTH_TOKEN_REVOKED',
  AUTH_RESET_CODE_INVALID: 'AUTH_RESET_CODE_INVALID',
  AUTH_RESET_CODE_EXPIRED: 'AUTH_RESET_CODE_EXPIRED',
  AUTH_RESET_TOO_MANY_ATTEMPTS: 'AUTH_RESET_TOO_MANY_ATTEMPTS',
  SYNC_MUTATION_INVALID: 'SYNC_MUTATION_INVALID',
  SYNC_ENTITY_NOT_FOUND: 'SYNC_ENTITY_NOT_FOUND',
  SYNC_VERSION_CONFLICT: 'SYNC_VERSION_CONFLICT',
  TRIP_NOT_FOUND: 'TRIP_NOT_FOUND',
  TRIP_INVALID_DATES: 'TRIP_INVALID_DATES',
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  RATE_LIMITED: 'RATE_LIMITED',
  NOT_FOUND: 'NOT_FOUND',
  UNAUTHORIZED: 'UNAUTHORIZED',
  INTERNAL: 'INTERNAL',
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

export const ErrorCodeSchema = z.enum([
  ErrorCode.AUTH_INVALID_CREDENTIALS,
  ErrorCode.AUTH_EMAIL_EXISTS,
  ErrorCode.AUTH_TOKEN_EXPIRED,
  ErrorCode.AUTH_TOKEN_REVOKED,
  ErrorCode.AUTH_RESET_CODE_INVALID,
  ErrorCode.AUTH_RESET_CODE_EXPIRED,
  ErrorCode.AUTH_RESET_TOO_MANY_ATTEMPTS,
  ErrorCode.SYNC_MUTATION_INVALID,
  ErrorCode.SYNC_ENTITY_NOT_FOUND,
  ErrorCode.SYNC_VERSION_CONFLICT,
  ErrorCode.TRIP_NOT_FOUND,
  ErrorCode.TRIP_INVALID_DATES,
  ErrorCode.VALIDATION_FAILED,
  ErrorCode.RATE_LIMITED,
  ErrorCode.NOT_FOUND,
  ErrorCode.UNAUTHORIZED,
  ErrorCode.INTERNAL,
]);

// Matches the api-design skill: { error: { code, message, details?, requestId? } }
export const ApiErrorSchema = z.object({
  error: z.object({
    code: ErrorCodeSchema,
    message: z.string(),
    details: z.unknown().optional(),
    requestId: z.string().optional(),
  }),
});

export type ApiError = z.infer<typeof ApiErrorSchema>;
