import type { FastifyInstance, FastifyRequest } from 'fastify';
import { sharedPlugin } from '../lib/plugin.js';
import { TokenInvalidError } from '../modules/auth/errors.js';
import { verifyAccessToken } from '../modules/auth/token.js';

export interface AuthenticatedUser {
  id: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    user: AuthenticatedUser | null;
  }
}

const BEARER_PREFIX = 'Bearer ';

// preHandler for protected routes. userId only ever comes from the verified token.
export async function requireAuth(request: FastifyRequest): Promise<void> {
  const header = request.headers.authorization;
  if (!header?.startsWith(BEARER_PREFIX)) throw new TokenInvalidError();

  const token = header.slice(BEARER_PREFIX.length).trim();
  if (token.length === 0) throw new TokenInvalidError();

  const { sub } = await verifyAccessToken(token);
  request.user = { id: sub };
}

// Narrowing helper for handlers behind requireAuth; the throw is unreachable in practice.
export function currentUserId(request: FastifyRequest): string {
  if (!request.user) throw new TokenInvalidError();
  return request.user.id;
}

export const authPlugin = sharedPlugin(async (app: FastifyInstance) => {
  app.decorateRequest('user', null);
});
