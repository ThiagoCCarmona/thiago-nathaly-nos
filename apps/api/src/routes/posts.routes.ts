import { randomUUID } from 'node:crypto';
import rateLimit from '@fastify/rate-limit';
import { createPostSchema, updatePostSchema } from '@nos/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppEnv } from '../config/env.js';
import { ptBrRateLimitErrorResponseBuilder } from '../lib/rate-limit.js';
import { requireAuth, resolveAuth } from '../plugins/auth.plugin.js';
import { isUuid } from '../services/media.service.js';
import {
  PostValidationError,
  VISITOR_COOKIE_NAME,
  VISITOR_COOKIE_TTL_SECONDS,
  type PostsService,
} from '../services/posts.service.js';

const postsVisibilityQuerySchema = z.object({
  visibility: z.enum(['all', 'public', 'private']).default('all'),
});

export interface PostsRoutesOptions {
  env: AppEnv;
  postsService: PostsService;
  rateLimit?: {
    max: number;
    timeWindow: string | number;
  };
}

/**
 * Registers authenticated feed CRUD routes and the rate-limited like endpoint.
 * @fastify/rate-limit stays encapsulated here so only POST /api/posts/:id/like is limited.
 */
export async function postsRoutes(
  app: FastifyInstance,
  opts: PostsRoutesOptions,
): Promise<void> {
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: ptBrRateLimitErrorResponseBuilder,
  });

  const likeRateLimit = {
    max: opts.rateLimit?.max ?? 30,
    timeWindow: opts.rateLimit?.timeWindow ?? '1 minute',
  };

  app.get('/api/posts', { preHandler: requireAuth }, async (request, reply) => {
    if (!request.authUser) {
      return reply.code(401).send({ error: 'Não autenticado' });
    }
    const parsedQuery = postsVisibilityQuerySchema.safeParse(request.query);
    if (!parsedQuery.success) {
      return reply.code(400).send({ error: 'Filtro de visibilidade inválido' });
    }

    const voterKey = `user:${request.authUser.id}`;
    const posts = await opts.postsService.listPosts(
      parsedQuery.data.visibility,
      voterKey,
    );
    return reply.code(200).send({ posts });
  });

  app.post('/api/posts', { preHandler: requireAuth }, async (request, reply) => {
    if (!request.authUser) {
      return reply.code(401).send({ error: 'Não autenticado' });
    }
    const parsed = createPostSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
    }

    try {
      const post = await opts.postsService.createPost(
        request.authUser.id,
        parsed.data,
      );
      return reply.code(201).send(post);
    } catch (err: unknown) {
      if (err instanceof PostValidationError) {
        return reply.code(err.statusCode).send({ error: err.message });
      }
      throw err;
    }
  });

  app.patch<{ Params: { id: string } }>(
    '/api/posts/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      const parsed = updatePostSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }

      try {
        const updated = await opts.postsService.updatePost(
          request.params.id,
          parsed.data,
          `user:${request.authUser.id}`,
        );
        if (!updated) {
          return reply.code(404).send({ error: 'Post não encontrado' });
        }
        return reply.code(200).send(updated);
      } catch (err: unknown) {
        if (err instanceof PostValidationError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/posts/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      const deleted = await opts.postsService.deletePost(request.params.id);
      if (!deleted) {
        return reply.code(404).send({ error: 'Post não encontrado' });
      }
      return reply.code(200).send({ ok: true });
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/posts/:id/like',
    {
      preHandler: resolveAuth,
      config: {
        rateLimit: likeRateLimit,
      },
    },
    async (request, reply) => {
      const isAuthenticated = request.authUser !== null;
      let voterKey: string;
      let cookieToMint: string | null = null;

      if (request.authUser) {
        voterKey = `user:${request.authUser.id}`;
      } else {
        const existingVisitor = request.cookies[VISITOR_COOKIE_NAME];
        if (existingVisitor && isUuid(existingVisitor)) {
          voterKey = `visitor:${existingVisitor.toLowerCase()}`;
        } else {
          cookieToMint = randomUUID();
          voterKey = `visitor:${cookieToMint}`;
        }
      }

      const result = await opts.postsService.toggleLike(
        request.params.id,
        voterKey,
        isAuthenticated,
      );
      if (!result) {
        return reply.code(404).send({ error: 'Post não encontrado' });
      }

      if (cookieToMint) {
        reply.setCookie(VISITOR_COOKIE_NAME, cookieToMint, {
          httpOnly: true,
          secure: opts.env.NODE_ENV === 'production',
          sameSite: 'lax',
          path: '/',
          maxAge: VISITOR_COOKIE_TTL_SECONDS,
        });
      }

      return reply.code(200).send(result);
    },
  );
}
