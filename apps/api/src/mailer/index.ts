import type { FastifyBaseLogger } from 'fastify';
import { config } from '../config.js';
import { createConsoleMailer } from './console.js';
import type { Mailer } from './types.js';

export type { Mailer } from './types.js';

export function createMailer(logger: FastifyBaseLogger): Mailer {
  if (config.nodeEnv === 'production') {
    throw new Error(
      'Console mailer must not be used in production. Set up the Resend transport first.',
    );
  }
  return createConsoleMailer(logger);
}
