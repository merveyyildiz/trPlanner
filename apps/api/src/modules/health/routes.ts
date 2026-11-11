import type { FastifyInstance } from 'fastify';
import { pingDatabase } from '../../db/client.js';
import { API_VERSION } from '@trplanner/shared';

export async function healthRoutes(app: FastifyInstance): Promise<void> {
  app.get('/health', async (_request, reply) => {
    const dbOk = await pingDatabase();

    const body = {
      status: 'ok' as const,
      version: API_VERSION,
      db: dbOk ? ('ok' as const) : ('error' as const),
    };

    if (!dbOk) {
      return reply.status(503).send({ ...body, status: 'degraded' as const });
    }

    return reply.send(body);
  });
}
