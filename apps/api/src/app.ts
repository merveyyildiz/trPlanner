import Fastify from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import { healthRoutes } from './modules/health/routes.js';

export async function buildApp() {
  const isTest = process.env['NODE_ENV'] === 'test';
  const app = Fastify({
    logger: isTest
      ? false
      : {
          transport:
            process.env['NODE_ENV'] !== 'production' ? { target: 'pino-pretty' } : undefined,
          redact: [
            'req.headers.authorization',
            'req.headers.cookie',
            'req.body.password',
            'req.body.token',
            'req.body.refreshToken',
          ],
        },
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(healthRoutes, { prefix: '/v1' });

  return app;
}
