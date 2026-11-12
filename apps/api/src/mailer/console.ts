import type { FastifyBaseLogger } from 'fastify';
import type { Mailer } from './types.js';

// Development transport only: the code is logged deliberately so a developer can complete the
// flow without an email provider. Never use in production (see createMailer).
export function createConsoleMailer(logger: FastifyBaseLogger): Mailer {
  return {
    async sendPasswordResetCode(email, code) {
      logger.info({ email, code }, 'password reset code (console mailer)');
    },
  };
}
