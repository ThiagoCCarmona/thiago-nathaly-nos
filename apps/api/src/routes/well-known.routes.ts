import type { FastifyInstance } from 'fastify';
import type { AppEnv } from '../config/env.js';

export interface WellKnownRoutesOptions {
  env: AppEnv;
}

/** Serves Android Digital Asset Links when ANDROID_ASSETLINKS_JSON is configured. */
export async function wellKnownRoutes(
  app: FastifyInstance,
  opts: WellKnownRoutesOptions,
): Promise<void> {
  const rawJson = opts.env.ANDROID_ASSETLINKS_JSON;
  const parsedJson: unknown = rawJson ? JSON.parse(rawJson) : null;

  app.get('/.well-known/assetlinks.json', async (_request, reply) => {
    if (!rawJson) {
      return reply.code(404).send({ error: 'Not Found' });
    }
    return reply
      .code(200)
      .type('application/json; charset=utf-8')
      .send(parsedJson);
  });
}
