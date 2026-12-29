import rateLimit from '@fastify/rate-limit';
import {
  createSacMessageSchema,
  createSacTicketSchema,
  requestSacAiReplySchema,
  sacStatusSchema,
  sacTriageRequestSchema,
  updateSacStatusSchema,
} from '@nos/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ptBrRateLimitErrorResponseBuilder } from '../lib/rate-limit.js';
import { requireAuth } from '../plugins/auth.plugin.js';
import {
  GeminiConfigError,
  GeminiUnavailableError,
} from '../services/gemini.service.js';
import { isUuid } from '../services/media.service.js';
import {
  SacForbiddenError,
  SacNotFoundError,
  SacValidationError,
  type SacService,
} from '../services/sac.service.js';

const listSacTicketsQuerySchema = z.object({
  view: z.enum(['mine_opened', 'my_improvements', 'all']).default('all'),
  status: sacStatusSchema.optional(),
});

export interface SacRoutesOptions {
  sacService: SacService;
  aiRateLimit?: {
    max: number;
    timeWindow: string | number;
  };
}

/**
 * Registers SAC do Casal routes: Gemini-guided triage, sequential protocol
 * creation, improvement-area listing, message threads with respondent
 * auto-transition, respondent-only AI reply drafts, and complainant-only
 * status transitions. Rate limiting is encapsulated strictly on AI endpoints.
 */
export async function sacRoutes(
  app: FastifyInstance,
  opts: SacRoutesOptions,
): Promise<void> {
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: ptBrRateLimitErrorResponseBuilder,
  });

  const rateLimitConfig = {
    max: opts.aiRateLimit?.max ?? 10,
    timeWindow: opts.aiRateLimit?.timeWindow ?? '1 minute',
    keyGenerator: (request: { authUser: { id: string } | null; ip: string }) =>
      request.authUser?.id ?? request.ip,
  };

  const triageRateLimiter = app.rateLimit(rateLimitConfig);
  const aiReplyRateLimiter = app.rateLimit(rateLimitConfig);

  app.post(
    '/api/sac/triage',
    { preHandler: [requireAuth, triageRateLimiter] },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      const parsed = sacTriageRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }

      try {
        const result = await opts.sacService.runTriage(
          request.authUser,
          parsed.data,
        );
        return reply.code(200).send(result);
      } catch (err: unknown) {
        if (
          err instanceof SacValidationError ||
          err instanceof GeminiConfigError ||
          err instanceof GeminiUnavailableError
        ) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );

  app.post(
    '/api/sac/tickets',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      const parsed = createSacTicketSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }

      try {
        const created = await opts.sacService.createTicket(
          request.authUser,
          parsed.data,
        );
        return reply.code(201).send(created);
      } catch (err: unknown) {
        if (err instanceof SacValidationError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );

  app.get(
    '/api/sac/tickets',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      const parsedQuery = listSacTicketsQuerySchema.safeParse(request.query);
      if (!parsedQuery.success) {
        return reply.code(400).send({ error: 'Filtros de protocolos inválidos' });
      }

      const result = await opts.sacService.listTickets(
        request.authUser.id,
        parsedQuery.data,
      );
      return reply.code(200).send(result);
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/sac/tickets/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      if (!isUuid(request.params.id)) {
        return reply.code(404).send({ error: 'Protocolo SAC não encontrado' });
      }

      const detail = await opts.sacService.getTicketDetail(
        request.params.id,
        request.authUser.id,
      );
      if (!detail) {
        return reply.code(404).send({ error: 'Protocolo SAC não encontrado' });
      }
      return reply.code(200).send(detail);
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/sac/tickets/:id/messages',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      if (!isUuid(request.params.id)) {
        return reply.code(404).send({ error: 'Protocolo SAC não encontrado' });
      }
      const parsed = createSacMessageSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }

      try {
        const result = await opts.sacService.addMessage(
          request.params.id,
          request.authUser,
          parsed.data,
        );
        if (!result) {
          return reply
            .code(404)
            .send({ error: 'Protocolo SAC não encontrado' });
        }
        return reply.code(201).send(result);
      } catch (err: unknown) {
        if (err instanceof SacValidationError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/sac/tickets/:id/ai-reply',
    { preHandler: [requireAuth, aiReplyRateLimiter] },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      if (!isUuid(request.params.id)) {
        return reply.code(404).send({ error: 'Protocolo SAC não encontrado' });
      }
      const parsed = requestSacAiReplySchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }

      try {
        const result = await opts.sacService.generateAiReply(
          request.params.id,
          request.authUser,
          parsed.data,
        );
        return reply.code(200).send(result);
      } catch (err: unknown) {
        if (
          err instanceof SacNotFoundError ||
          err instanceof SacForbiddenError ||
          err instanceof SacValidationError ||
          err instanceof GeminiConfigError ||
          err instanceof GeminiUnavailableError
        ) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );

  app.patch<{ Params: { id: string } }>(
    '/api/sac/tickets/:id/status',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      if (!isUuid(request.params.id)) {
        return reply.code(404).send({ error: 'Protocolo SAC não encontrado' });
      }
      const parsed = updateSacStatusSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }

      try {
        const detail = await opts.sacService.updateStatus(
          request.params.id,
          request.authUser,
          parsed.data,
        );
        if (!detail) {
          return reply
            .code(404)
            .send({ error: 'Protocolo SAC não encontrado' });
        }
        return reply.code(200).send(detail);
      } catch (err: unknown) {
        if (
          err instanceof SacForbiddenError ||
          err instanceof SacValidationError
        ) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );
}
