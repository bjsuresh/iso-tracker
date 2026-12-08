import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import { authRoutes } from './auth.ts';
import type { Config } from './config.ts';
import type { Db } from './db.ts';
import { syncRoutes } from './sync.ts';

export const VERSION = '1.0.0';

export async function buildApp(db: Db, cfg: Config, logger: boolean | object = true): Promise<FastifyInstance> {
  const app = Fastify({ logger, trustProxy: cfg.trustProxy, bodyLimit: 1024 * 1024 });

  await app.register(cors, {
    origin: cfg.corsOrigins,
    methods: ['GET', 'POST'],
    allowedHeaders: ['Authorization', 'Content-Type'],
    maxAge: 86400,
  });
  await app.register(rateLimit, {
    max: 300,
    timeWindow: '1 minute',
    errorResponseBuilder: (_req, ctx) => ({
      statusCode: ctx.statusCode,
      message: `Too many tries. Wait ${Math.ceil(ctx.ttl / 1000)} seconds and try again.`,
    }),
  });

  // Every error answers { error: "…" }: the message for client errors, a plain one for server errors.
  app.setErrorHandler((err: FastifyError, req, reply) => {
    const status = err.statusCode && err.statusCode >= 400 ? err.statusCode : 500;
    if (status >= 500) req.log.error(err);
    const message = err.validation ? `Invalid request: ${err.message}` : err.message;
    return reply.code(status).send({ error: status >= 500 ? 'The server failed. Try again later.' : message });
  });
  app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: 'Not found.' }));

  app.get('/api/health', { config: { rateLimit: false } }, async () => {
    await db.query('SELECT 1');
    return { ok: true, service: 'iso-tracker-server', version: VERSION };
  });

  authRoutes(app, db, cfg);
  syncRoutes(app, db);
  return app;
}
