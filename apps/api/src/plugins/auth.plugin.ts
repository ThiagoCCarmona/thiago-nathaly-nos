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
  interface FastifyInstance {
    authPluginState: AuthPluginOptions;
  }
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

/**
 * Opt-in preHandler that resolves the nos_session cookie into request.authUser
 * and refreshes the cookie on sliding renewal. Kept off global onRequest so
 * health checks, login (before rate limiting), logout, well-known, and static
 * routes never trigger session DB lookups.
 */
export async function resolveAuth(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  request.authUser = null;

  const rawToken = request.cookies[SESSION_COOKIE_NAME];
  if (!rawToken) {
    return;
  }

  const { authService, env } = request.server.authPluginState;
  const session = await authService.validateSession(rawToken);
  if (!session) {
    return;
  }

  request.authUser = session.user;
  if (session.renewed) {
    setSessionCookie(reply, env, rawToken);
  }
}

/** Fastify preHandler guard that resolves the session and rejects unauthenticated requests with 401. */
export async function requireAuth(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  if (!request.authUser) {
    await resolveAuth(request, reply);
  }
  if (!request.authUser) {
    await reply.code(401).send({ error: 'Não autenticado' });
  }
}

async function authPluginImpl(
  app: FastifyInstance,
  opts: AuthPluginOptions,
): Promise<void> {
  await app.register(cookie);
  app.decorate('authPluginState', opts);
  app.decorateRequest('authUser', null);
}

export const authPlugin = Object.assign(authPluginImpl, {
  [Symbol.for('skip-override')]: true,
});
