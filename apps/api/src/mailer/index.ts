import type { FastifyBaseLogger } from 'fastify';
import { config } from '../config.js';
import { createConsoleMailer } from './console.js';
import { createResendMailer } from './resend.js';
import type { Mailer } from './types.js';

export type { Mailer } from './types.js';

export function createMailer(logger: FastifyBaseLogger): Mailer {
  if (config.resendApiKey !== undefined && config.mailFrom !== undefined) {
    return createResendMailer({
      apiKey: config.resendApiKey,
      from: config.mailFrom,
      expiryMinutes: config.passwordResetExpiryMinutes,
    });
  }
  if (config.nodeEnv === 'production') {
    // config.ts already refuses to start without both values; this keeps the guard local too.
    throw new Error('RESEND_API_KEY and MAIL_FROM are required in production.');
  }
  return createConsoleMailer(logger);
}
