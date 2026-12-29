import rateLimit from '@fastify/rate-limit';
import { loginRequestSchema } from '@nos/shared';
import type { FastifyInstance } from 'fastify';
import type { AppEnv } from '../config/env.js';
import { ptBrRateLimitErrorResponseBuilder } from '../lib/rate-limit.js';
import {
  clearSessionCookie,
  requireAuth,
  setSessionCookie,
} from '../plugins/auth.plugin.js';
import {
  INVALID_CREDENTIALS_MESSAGE,
  SESSION_COOKIE_NAME,
  type AuthService,
} from '../services/auth.service.js';

export interface AuthRoutesOptions {
  env: AppEnv;
  authService: AuthService;
  rateLimit?: {
    max: number;
    timeWindow: string | number;
  };
}

/**
 * Registers login, logout, and session introspection routes.
 * Public registration and forgot-password endpoints intentionally do not exist.
 */
export async function authRoutes(
  app: FastifyInstance,
  opts: AuthRoutesOptions,
): Promise<void> {
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: ptBrRateLimitErrorResponseBuilder,
  });

  const loginRateLimit = {
    max: opts.rateLimit?.max ?? 5,
    timeWindow: opts.rateLimit?.timeWindow ?? '15 minutes',
  };

  app.post(
    '/api/auth/login',
    {
      config: {
        rateLimit: loginRateLimit,
      },
    },
    async (request, reply) => {
      const parsed = loginRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Preencha usuário e senha' });
      }

      const result = await opts.authService.authenticate(
        parsed.data.username,
        parsed.data.password,
      );
      if (!result) {
        return reply.code(401).send({ error: INVALID_CREDENTIALS_MESSAGE });
      }

      setSessionCookie(reply, opts.env, result.rawToken);
      return reply.code(200).send({ user: result.user });
    },
  );

  app.post('/api/auth/logout', async (request, reply) => {
    const rawToken = request.cookies[SESSION_COOKIE_NAME];
    if (rawToken) {
      await opts.authService.logout(rawToken);
    }
    clearSessionCookie(reply, opts.env);
    return reply.code(200).send({ ok: true });
  });

  app.get('/api/auth/me', { preHandler: requireAuth }, async (request, reply) => {
    return reply.code(200).send({ user: request.authUser });
  });
}
