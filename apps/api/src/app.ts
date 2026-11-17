import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import Fastify from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import { config } from './config.js';
import { uuidv7 } from './lib/uuid.js';
import { createMailer, type Mailer } from './mailer/index.js';
import { authRoutes } from './modules/auth/routes.js';
import { healthRoutes } from './modules/health/routes.js';
import { syncRoutes } from './modules/sync/routes.js';
import { tripRoutes } from './modules/trips/routes.js';
import { authPlugin } from './plugins/auth.js';
import { errorHandlerPlugin } from './plugins/error-handler.js';

export interface BuildAppOptions {
  mailer?: Mailer;
  // Tests that hammer auth endpoints disable limiting; rate-limit tests leave it on.
  rateLimitEnabled?: boolean;
}

export async function buildApp(options: BuildAppOptions = {}) {
  const isTest = config.nodeEnv === 'test';
  const app = Fastify({
    genReqId: () => uuidv7(),
    logger: isTest
      ? false
      : {
          transport: config.nodeEnv !== 'production' ? { target: 'pino-pretty' } : undefined,
          redact: [
            'req.headers.authorization',
            'req.headers.cookie',
            'req.body.password',
            'req.body.newPassword',
            'req.body.code',
            'req.body.token',
            'req.body.refreshToken',
          ],
        },
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(cors, {
    origin: config.nodeEnv === 'production' ? false : [/^http:\/\/localhost:\d+$/],
    credentials: true,
  });
  await app.register(errorHandlerPlugin);
  await app.register(authPlugin);
  await app.register(rateLimit, {
    global: true,
    max: 100,
    timeWindow: '1 minute',
    allowList: () => options.rateLimitEnabled === false,
  });

  const mailer = options.mailer ?? createMailer(app.log);

  await app.register(healthRoutes, { prefix: '/v1' });
  await app.register(authRoutes, { prefix: '/v1/auth', mailer });
  await app.register(tripRoutes, { prefix: '/v1/trips' });
  await app.register(syncRoutes, { prefix: '/v1/sync' });

  return app;
}
