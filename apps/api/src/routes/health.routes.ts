import type { HealthResponse } from '@nos/shared';
import type { FastifyInstance } from 'fastify';

export interface HealthRoutesOptions {
  checkDb: () => Promise<boolean>;
}

/** Registers GET /api/health, reporting 200 when Postgres is reachable or 503 otherwise. */
export async function healthRoutes(
  app: FastifyInstance,
  opts: HealthRoutesOptions,
): Promise<void> {
  app.get('/api/health', async (_request, reply) => {
    let isDbUp = false;
    try {
      isDbUp = await opts.checkDb();
    } catch {
      isDbUp = false;
    }

    const payload: HealthResponse = {
      status: isDbUp ? 'ok' : 'error',
      db: isDbUp ? 'up' : 'down',
      timestamp: new Date().toISOString(),
    };

    return reply.code(isDbUp ? 200 : 503).send(payload);
  });
}
