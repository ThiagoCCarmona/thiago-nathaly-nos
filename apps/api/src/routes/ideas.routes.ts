import rateLimit from '@fastify/rate-limit';
import {
  budgetTierSchema,
  createIdeaSchema,
  generateIdeasSchema,
  ideaCategorySchema,
  ideaStatusSchema,
  randomizeIdeasSchema,
  updateIdeaSchema,
  usernameSchema,
} from '@nos/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ptBrRateLimitErrorResponseBuilder } from '../lib/rate-limit.js';
import { requireAuth } from '../plugins/auth.plugin.js';
import {
  GeminiConfigError,
  GeminiUnavailableError,
} from '../services/gemini.service.js';
import {
  IdeasForbiddenError,
  IdeasValidationError,
  type IdeasService,
} from '../services/ideas.service.js';
import { isUuid } from '../services/media.service.js';

const booleanQueryParamSchema = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true');

const listIdeasQuerySchema = z.object({
  category: ideaCategorySchema.optional(),
  targetUsername: usernameSchema.optional(),
  secretOnly: booleanQueryParamSchema.optional(),
  status: ideaStatusSchema.optional(),
  budgetTier: budgetTierSchema.optional(),
});

export interface IdeasRoutesOptions {
  ideasService: IdeasService;
  generateRateLimit?: {
    max: number;
    timeWindow: string | number;
  };
}

/**
 * Registers private Ideas Hub, Secret Gift Mode, Randomizer, and Gemini AI
 * suggestion routes. Rate limiting is encapsulated here strictly for AI calls.
 */
export async function ideasRoutes(
  app: FastifyInstance,
  opts: IdeasRoutesOptions,
): Promise<void> {
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: ptBrRateLimitErrorResponseBuilder,
  });

  const generateRateLimiter = app.rateLimit({
    max: opts.generateRateLimit?.max ?? 10,
    timeWindow: opts.generateRateLimit?.timeWindow ?? '1 minute',
    keyGenerator: (request) => request.authUser?.id ?? request.ip,
  });

  app.get(
    '/api/ideas',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      const parsedQuery = listIdeasQuerySchema.safeParse(request.query);
      if (!parsedQuery.success) {
        return reply.code(400).send({ error: 'Filtros de ideias inválidos' });
      }

      const items = await opts.ideasService.listIdeas(
        request.authUser.id,
        parsedQuery.data,
      );
      return reply.code(200).send({ ideas: items });
    },
  );

  app.post(
    '/api/ideas',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      const parsed = createIdeaSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }

      try {
        const created = await opts.ideasService.createIdea(
          request.authUser,
          parsed.data,
        );
        return reply.code(201).send(created);
      } catch (err: unknown) {
        if (err instanceof IdeasValidationError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );

  app.patch<{ Params: { id: string } }>(
    '/api/ideas/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      if (!isUuid(request.params.id)) {
        return reply.code(404).send({ error: 'Ideia não encontrada' });
      }
      const parsed = updateIdeaSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }

      try {
        const updated = await opts.ideasService.updateIdea(
          request.params.id,
          request.authUser.id,
          parsed.data,
        );
        if (!updated) {
          return reply.code(404).send({ error: 'Ideia não encontrada' });
        }
        return reply.code(200).send(updated);
      } catch (err: unknown) {
        if (
          err instanceof IdeasValidationError ||
          err instanceof IdeasForbiddenError
        ) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/ideas/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      if (!isUuid(request.params.id)) {
        return reply.code(404).send({ error: 'Ideia não encontrada' });
      }

      const deleted = await opts.ideasService.deleteIdea(
        request.params.id,
        request.authUser.id,
      );
      if (!deleted) {
        return reply.code(404).send({ error: 'Ideia não encontrada' });
      }
      return reply.code(200).send({ ok: true });
    },
  );

  app.post(
    '/api/ideas/randomize',
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsed = randomizeIdeasSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }

      const result = await opts.ideasService.randomize(parsed.data);
      return reply.code(200).send(result);
    },
  );

  app.post(
    '/api/ideas/generate',
    {
      preHandler: [requireAuth, generateRateLimiter],
    },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      const parsed = generateIdeasSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }

      try {
        const result = await opts.ideasService.generate(
          request.authUser,
          parsed.data,
        );
        return reply.code(200).send(result);
      } catch (err: unknown) {
        if (err instanceof IdeasValidationError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        if (
          err instanceof GeminiConfigError ||
          err instanceof GeminiUnavailableError
        ) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );
}
