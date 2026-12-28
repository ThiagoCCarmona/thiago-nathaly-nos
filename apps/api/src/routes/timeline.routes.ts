import {
  createTimelineItemSchema,
  updateTimelineItemSchema,
} from '@nos/shared';
import type { FastifyInstance } from 'fastify';
import { requireAuth } from '../plugins/auth.plugin.js';
import {
  TimelineValidationError,
  type TimelineService,
} from '../services/timeline.service.js';

export interface TimelineRoutesOptions {
  timelineService: TimelineService;
}

/**
 * Registers authenticated couple timeline CRUD routes.
 * Public showcase reads flow through TimelineService.listPublicTimeline().
 */
export async function timelineRoutes(
  app: FastifyInstance,
  opts: TimelineRoutesOptions,
): Promise<void> {
  app.get(
    '/api/timeline',
    { preHandler: requireAuth },
    async (_request, reply) => {
      const items = await opts.timelineService.listTimeline();
      return reply.code(200).send({ items });
    },
  );

  app.post(
    '/api/timeline',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      const parsed = createTimelineItemSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }

      try {
        const item = await opts.timelineService.createTimelineItem(
          request.authUser.id,
          parsed.data,
        );
        return reply.code(201).send(item);
      } catch (err: unknown) {
        if (err instanceof TimelineValidationError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );

  app.patch<{ Params: { id: string } }>(
    '/api/timeline/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsed = updateTimelineItemSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }

      try {
        const updated = await opts.timelineService.updateTimelineItem(
          request.params.id,
          parsed.data,
        );
        if (!updated) {
          return reply
            .code(404)
            .send({ error: 'Marco da timeline não encontrado' });
        }
        return reply.code(200).send(updated);
      } catch (err: unknown) {
        if (err instanceof TimelineValidationError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/timeline/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      const deleted = await opts.timelineService.deleteTimelineItem(
        request.params.id,
      );
      if (!deleted) {
        return reply
          .code(404)
          .send({ error: 'Marco da timeline não encontrado' });
      }
      return reply.code(200).send({ ok: true });
    },
  );
}
