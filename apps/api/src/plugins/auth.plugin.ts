import cookie from '@fastify/cookie';
import type { AuthUser } from '@nos/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AppEnv } from '../config/env.js';
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  type AuthService,
} from '../services/auth.service.js';

declare module 'fastify' {
  interface FastifyRequest {
    authUser: AuthUser | null;
  }
}

export interface AuthPluginOptions {
  env: AppEnv;
  authService: AuthService;
}

export function getSessionCookieOptions(env: AppEnv) {
  return {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  };
}

export function setSessionCookie(
  reply: FastifyReply,
  env: AppEnv,
  rawToken: string,
): void {
  reply.setCookie(SESSION_COOKIE_NAME, rawToken, getSessionCookieOptions(env));
}

export function clearSessionCookie(reply: FastifyReply, env: AppEnv): void {
  reply.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
  });
}

/** Fastify preHandler guard that rejects unauthenticated requests with 401. */
export async function requireAuth(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  if (!request.authUser) {
    await reply.code(401).send({ error: 'Não autenticado' });
  }
}

async function authPluginImpl(
  app: FastifyInstance,
  opts: AuthPluginOptions,
): Promise<void> {
  await app.register(cookie);
  app.decorateRequest('authUser', null);

  app.addHook('onRequest', async (request, reply) => {
    request.authUser = null;

    const rawToken = request.cookies[SESSION_COOKIE_NAME];
    if (!rawToken) {
      return;
    }

    const session = await opts.authService.validateSession(rawToken);
    if (!session) {
      return;
    }

    request.authUser = session.user;

    const pathname = request.url.split('?')[0] ?? '/';
    const isLogout = request.method === 'POST' && pathname === '/api/auth/logout';
    if (session.renewed && !isLogout) {
      setSessionCookie(reply, opts.env, rawToken);
    }
  });
}

export const authPlugin = Object.assign(authPluginImpl, {
  [Symbol.for('skip-override')]: true,
});
