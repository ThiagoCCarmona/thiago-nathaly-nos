import {
  createCounterSchema,
  updateCounterSchema,
  updateCoupleSettingsSchema,
} from '@nos/shared';
import type { FastifyInstance } from 'fastify';
import { requireAuth, resolveAuth } from '../plugins/auth.plugin.js';
import { isUuid } from '../services/media.service.js';
import { VISITOR_COOKIE_NAME } from '../services/posts.service.js';
import {
  ShowcaseValidationError,
  type ShowcaseService,
} from '../services/showcase.service.js';

export interface ShowcaseRoutesOptions {
  showcaseService: ShowcaseService;
}

/**
 * Registers the public showcase read endpoint and authenticated couple
 * settings and configurable counter management routes.
 */
export async function showcaseRoutes(
  app: FastifyInstance,
  opts: ShowcaseRoutesOptions,
): Promise<void> {
  app.get(
    '/api/public/showcase',
    { preHandler: resolveAuth },
    async (request, reply) => {
      let voterKey: string | null = null;
      if (request.authUser) {
        voterKey = `user:${request.authUser.id}`;
      } else {
        const existingVisitor = request.cookies[VISITOR_COOKIE_NAME];
        if (existingVisitor && isUuid(existingVisitor)) {
          voterKey = `visitor:${existingVisitor.toLowerCase()}`;
        }
      }

      const showcase = await opts.showcaseService.getPublicShowcase(voterKey);
      return reply.code(200).send(showcase);
    },
  );

  app.get(
    '/api/settings',
    { preHandler: requireAuth },
    async (_request, reply) => {
      const settings = await opts.showcaseService.getCoupleSettings();
      return reply.code(200).send(settings);
    },
  );

  app.patch(
    '/api/settings',
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsed = updateCoupleSettingsSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }

      try {
        const updated = await opts.showcaseService.updateCoupleSettings(
          parsed.data,
        );
        return reply.code(200).send(updated);
      } catch (err: unknown) {
        if (err instanceof ShowcaseValidationError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );

  app.get(
    '/api/counters',
    { preHandler: requireAuth },
    async (_request, reply) => {
      const counters = await opts.showcaseService.listCounters(false);
      return reply.code(200).send({ counters });
    },
  );

  app.post(
    '/api/counters',
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsed = createCounterSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }

      const created = await opts.showcaseService.createCounter(parsed.data);
      return reply.code(201).send(created);
    },
  );

  app.patch<{ Params: { id: string } }>(
    '/api/counters/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsed = updateCounterSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }

      const updated = await opts.showcaseService.updateCounter(
        request.params.id,
        parsed.data,
      );
      if (!updated) {
        return reply.code(404).send({ error: 'Contador não encontrado' });
      }
      return reply.code(200).send(updated);
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/counters/:id/reset',
    { preHandler: requireAuth },
    async (request, reply) => {
      try {
        const updated = await opts.showcaseService.resetCounter(
          request.params.id,
        );
        if (!updated) {
          return reply.code(404).send({ error: 'Contador não encontrado' });
        }
        return reply.code(200).send(updated);
      } catch (err: unknown) {
        if (err instanceof ShowcaseValidationError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/counters/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      const deleted = await opts.showcaseService.deleteCounter(
        request.params.id,
      );
      if (!deleted) {
        return reply.code(404).send({ error: 'Contador não encontrado' });
      }
      return reply.code(200).send({ ok: true });
    },
  );
}
