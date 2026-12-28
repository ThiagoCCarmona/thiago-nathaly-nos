import { createWidgetTokenSchema } from '@nos/shared';
import type { FastifyInstance } from 'fastify';
import { requireAuth, resolveAuth } from '../plugins/auth.plugin.js';
import type { WidgetService } from '../services/widget.service.js';

export interface WidgetRoutesOptions {
  widgetService: WidgetService;
}

function extractBearerToken(
  header: string | string[] | undefined,
): string | null {
  if (typeof header !== 'string') {
    return null;
  }
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match?.[1] ?? null;
}

/**
 * Registers revocable widget bearer token management routes (`requireAuth`)
 * and the minimal `GET /api/widget/summary` endpoint supporting either
 * `Authorization: Bearer <nosw_...>` or an authenticated session cookie.
 */
export async function widgetRoutes(
  app: FastifyInstance,
  opts: WidgetRoutesOptions,
): Promise<void> {
  app.get(
    '/api/widget/tokens',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      const tokens = await opts.widgetService.listTokens(request.authUser.id);
      return reply.code(200).send({ tokens });
    },
  );

  app.post(
    '/api/widget/tokens',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      const parsed = createWidgetTokenSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }

      const created = await opts.widgetService.createToken(
        request.authUser.id,
        parsed.data.label,
      );
      return reply.code(201).send(created);
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/widget/tokens/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      const revoked = await opts.widgetService.revokeToken(
        request.params.id,
        request.authUser.id,
      );
      if (!revoked) {
        return reply.code(404).send({ error: 'Token não encontrado' });
      }
      return reply.code(200).send({ ok: true });
    },
  );

  app.get(
    '/api/widget/summary',
    { preHandler: resolveAuth },
    async (request, reply) => {
      const authHeader = request.headers.authorization;
      if (authHeader !== undefined) {
        const bearerToken = extractBearerToken(authHeader);
        if (!bearerToken) {
          return reply.code(401).send({ error: 'Não autenticado' });
        }
        const verified = await opts.widgetService.verifyToken(bearerToken);
        if (!verified) {
          return reply.code(401).send({ error: 'Não autenticado' });
        }
      } else if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }

      const summary = await opts.widgetService.getSummary();
      return reply.code(200).send(summary);
    },
  );
}
