import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { TripDetailResponse, TripIdParams, TripListResponse } from '@trplanner/shared';
import { currentUserId, requireAuth } from '../../plugins/auth.js';
import * as service from './service.js';

export const tripRoutes: FastifyPluginAsync = async (app) => {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  typed.get(
    '/',
    { preHandler: requireAuth, schema: { response: { 200: TripListResponse } } },
    async (request) => service.listTrips(currentUserId(request)),
  );

  typed.get(
    '/:id',
    {
      preHandler: requireAuth,
      schema: { params: TripIdParams, response: { 200: TripDetailResponse } },
    },
    async (request) => service.getTripDetail(currentUserId(request), request.params.id),
  );
};
