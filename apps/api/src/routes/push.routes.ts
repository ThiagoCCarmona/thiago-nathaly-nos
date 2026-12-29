import rateLimit from '@fastify/rate-limit';
import {
  createQuickNotificationSchema,
  pushSubscriptionInputSchema,
  sendCustomNotificationSchema,
  unsubscribePushInputSchema,
  updateQuickNotificationSchema,
} from '@nos/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ptBrRateLimitErrorResponseBuilder } from '../lib/rate-limit.js';
import { requireAuth } from '../plugins/auth.plugin.js';
import { isUuid } from '../services/media.service.js';
import {
  PushNotFoundError,
  type PushService,
} from '../services/push.service.js';

const historyQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export interface PushRoutesOptions {
  pushService: PushService;
  rateLimit?: {
    max: number;
    timeWindow: string | number;
  };
}

/**
 * Registers strictly private Web Push subscription, quick preset CRUD,
 * custom push sending, and notification history routes.
 * `@fastify/rate-limit` is encapsulated here so only send endpoints are limited.
 */
export async function pushRoutes(
  app: FastifyInstance,
  opts: PushRoutesOptions,
): Promise<void> {
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: ptBrRateLimitErrorResponseBuilder,
  });

  const sendRateLimiter = app.rateLimit({
    max: opts.rateLimit?.max ?? 30,
    timeWindow: opts.rateLimit?.timeWindow ?? '1 minute',
  });

  app.get(
    '/api/push/vapid-public-key',
    { preHandler: requireAuth },
    async (_request, reply) => {
      return reply
        .code(200)
        .send({ publicKey: opts.pushService.getVapidPublicKey() });
    },
  );

  app.post(
    '/api/push/subscribe',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      const parsed = pushSubscriptionInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }

      await opts.pushService.upsertSubscription(
        request.authUser.id,
        parsed.data,
      );
      return reply.code(200).send({ ok: true });
    },
  );

  app.delete(
    '/api/push/subscribe',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      const parsed = unsubscribePushInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }

      await opts.pushService.removeSubscription(
        request.authUser.id,
        parsed.data.endpoint,
      );
      return reply.code(200).send({ ok: true });
    },
  );

  app.get(
    '/api/notifications/presets',
    { preHandler: requireAuth },
    async (_request, reply) => {
      const presets = await opts.pushService.listPresets();
      return reply.code(200).send({ presets });
    },
  );

  app.post(
    '/api/notifications/presets',
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsed = createQuickNotificationSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }

      const created = await opts.pushService.createPreset(parsed.data);
      return reply.code(201).send(created);
    },
  );

  app.patch<{ Params: { id: string } }>(
    '/api/notifications/presets/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!isUuid(request.params.id)) {
        return reply.code(404).send({ error: 'Atalho não encontrado' });
      }
      const parsed = updateQuickNotificationSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }

      const updated = await opts.pushService.updatePreset(
        request.params.id,
        parsed.data,
      );
      if (!updated) {
        return reply.code(404).send({ error: 'Atalho não encontrado' });
      }
      return reply.code(200).send(updated);
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/notifications/presets/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!isUuid(request.params.id)) {
        return reply.code(404).send({ error: 'Atalho não encontrado' });
      }
      const deleted = await opts.pushService.deletePreset(request.params.id);
      if (!deleted) {
        return reply.code(404).send({ error: 'Atalho não encontrado' });
      }
      return reply.code(200).send({ ok: true });
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/notifications/presets/:id/send',
    {
      preHandler: [requireAuth, sendRateLimiter],
    },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      if (!isUuid(request.params.id)) {
        return reply.code(404).send({ error: 'Atalho não encontrado' });
      }

      try {
        const log = await opts.pushService.sendQuickPreset(
          request.authUser.id,
          request.params.id,
        );
        if (!log) {
          return reply.code(404).send({ error: 'Atalho não encontrado' });
        }
        return reply.code(201).send(log);
      } catch (err: unknown) {
        if (err instanceof PushNotFoundError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );

  app.post(
    '/api/notifications/custom',
    {
      preHandler: [requireAuth, sendRateLimiter],
    },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      const parsed = sendCustomNotificationSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }

      try {
        const log = await opts.pushService.sendCustomNotification(
          request.authUser.id,
          parsed.data,
        );
        return reply.code(201).send(log);
      } catch (err: unknown) {
        if (err instanceof PushNotFoundError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );

  app.get(
    '/api/notifications/history',
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsedQuery = historyQuerySchema.safeParse(request.query);
      if (!parsedQuery.success) {
        return reply.code(400).send({ error: 'Limite de histórico inválido' });
      }

      const history = await opts.pushService.listHistory(
        parsedQuery.data.limit,
      );
      return reply.code(200).send({ history });
    },
  );
}
