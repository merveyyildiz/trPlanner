import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  SyncPullQuery,
  SyncPullResponse,
  SyncPushRequest,
  SyncPushResponse,
} from '@trplanner/shared';
import { currentUserId, requireAuth } from '../../plugins/auth.js';
import * as service from './service.js';

export const syncRoutes: FastifyPluginAsync = async (app) => {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  typed.post(
    '/push',
    {
      preHandler: requireAuth,
      schema: { body: SyncPushRequest, response: { 200: SyncPushResponse } },
    },
    async (request) =>
      service.processPush(currentUserId(request), request.body.mutations, request.log),
  );

  typed.get(
    '/pull',
    {
      preHandler: requireAuth,
      schema: { querystring: SyncPullQuery, response: { 200: SyncPullResponse } },
    },
    async (request) => {
      const { cursor, limit } = request.query;
      return service.processPull(currentUserId(request), cursor, limit);
    },
  );
};
