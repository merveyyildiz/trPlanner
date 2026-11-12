import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  AuthResponse,
  LoginRequest,
  LogoutRequest,
  MeResponse,
  PasswordResetConfirmBody,
  PasswordResetRequestBody,
  RefreshRequest,
  RefreshResponse,
  RegisterRequest,
} from '@trplanner/shared';
import type { Mailer } from '../../mailer/types.js';
import { currentUserId, requireAuth } from '../../plugins/auth.js';
import * as service from './service.js';

export interface AuthRoutesOptions {
  mailer: Mailer;
}

const MINUTE = '1 minute';

export const authRoutes: FastifyPluginAsync<AuthRoutesOptions> = async (app, { mailer }) => {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  typed.post(
    '/register',
    {
      config: { rateLimit: { max: 3, timeWindow: MINUTE } },
      schema: { body: RegisterRequest, response: { 201: AuthResponse } },
    },
    async (request, reply) => {
      const { email, password, displayName } = request.body;
      const result = await service.register(email, password, displayName);
      return reply.status(201).send(result);
    },
  );

  typed.post(
    '/login',
    {
      config: { rateLimit: { max: 5, timeWindow: MINUTE } },
      schema: { body: LoginRequest, response: { 200: AuthResponse } },
    },
    async (request) => service.login(request.body.email, request.body.password),
  );

  typed.post(
    '/refresh',
    {
      config: { rateLimit: { max: 10, timeWindow: MINUTE } },
      schema: { body: RefreshRequest, response: { 200: RefreshResponse } },
    },
    async (request) => service.refreshTokens(request.body.refreshToken),
  );

  typed.post(
    '/logout',
    {
      preHandler: requireAuth,
      schema: { body: LogoutRequest },
    },
    async (request, reply) => {
      await service.logout(currentUserId(request), request.body.refreshToken);
      return reply.status(204).send();
    },
  );

  typed.get(
    '/me',
    { preHandler: requireAuth, schema: { response: { 200: MeResponse } } },
    async (request) => ({ user: await service.getMe(currentUserId(request)) }),
  );

  typed.post(
    '/password-reset/request',
    {
      config: { rateLimit: { max: 3, timeWindow: MINUTE } },
      schema: { body: PasswordResetRequestBody },
    },
    async (request, reply) => {
      await service.requestPasswordReset(request.body.email, mailer, request.log);
      // Same response whether or not the email exists.
      return reply.status(202).send();
    },
  );

  typed.post(
    '/password-reset/confirm',
    {
      config: { rateLimit: { max: 10, timeWindow: MINUTE } },
      schema: { body: PasswordResetConfirmBody, response: { 200: AuthResponse } },
    },
    async (request) => {
      const { email, code, newPassword } = request.body;
      return service.confirmPasswordReset(email, code, newPassword);
    },
  );
};
