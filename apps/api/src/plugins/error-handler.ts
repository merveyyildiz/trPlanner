import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import { ErrorCode, type ApiError } from '@trplanner/shared';
import { sharedPlugin } from '../lib/plugin.js';
import { DomainError } from '../lib/errors.js';

interface ValidationDetail {
  path: string;
  issue: string;
}

function send(
  request: FastifyRequest,
  reply: FastifyReply,
  statusCode: number,
  code: ErrorCode,
  message: string,
  details?: unknown,
): FastifyReply {
  const body: ApiError = {
    error: { code, message, requestId: request.id, ...(details === undefined ? {} : { details }) },
  };
  return reply.status(statusCode).send(body);
}

function fromZodError(error: ZodError): ValidationDetail[] {
  return error.issues.map((issue) => ({ path: issue.path.join('.'), issue: issue.message }));
}

// Fastify reports schema validation failures through `error.validation`; instancePath is a
// JSON pointer such as "/email".
function fromFastifyValidation(error: FastifyError): ValidationDetail[] {
  return (error.validation ?? []).map((item) => ({
    path: item.instancePath.replace(/^\//, '').replaceAll('/', '.'),
    issue: item.message ?? 'invalid',
  }));
}

export const errorHandlerPlugin = sharedPlugin(async (app: FastifyInstance) => {
  app.addHook('onSend', async (request, reply) => {
    void reply.header('x-request-id', request.id);
  });

  app.setNotFoundHandler((request, reply) =>
    send(request, reply, 404, ErrorCode.NOT_FOUND, 'Route not found'),
  );

  app.setErrorHandler((error: FastifyError | Error, request, reply) => {
    if (error instanceof DomainError) {
      return send(request, reply, error.statusCode, error.code, error.message);
    }

    if (error instanceof ZodError) {
      return send(
        request,
        reply,
        400,
        ErrorCode.VALIDATION_FAILED,
        'Validation failed',
        fromZodError(error),
      );
    }

    const fastifyError = error as FastifyError;
    if (fastifyError.validation) {
      return send(
        request,
        reply,
        400,
        ErrorCode.VALIDATION_FAILED,
        'Validation failed',
        fromFastifyValidation(fastifyError),
      );
    }

    const status = fastifyError.statusCode;
    if (status === 429) {
      return send(
        request,
        reply,
        429,
        ErrorCode.RATE_LIMITED,
        'Too many requests; try again later',
      );
    }
    if (status === 400 || status === 413 || status === 415) {
      return send(request, reply, status, ErrorCode.VALIDATION_FAILED, 'Invalid request');
    }

    request.log.error({ err: error }, 'unhandled error');
    return send(request, reply, 500, ErrorCode.INTERNAL, 'Internal server error');
  });
});
