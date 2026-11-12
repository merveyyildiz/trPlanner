import type { FastifyInstance } from 'fastify';

type PluginFn = (app: FastifyInstance) => Promise<void>;

// Same effect as the fastify-plugin package: Fastify normally encapsulates plugins, so
// decorators and error handlers would not reach sibling routes. This marker opts out.
export function sharedPlugin(fn: PluginFn): PluginFn {
  return Object.assign(fn, { [Symbol.for('skip-override')]: true });
}
