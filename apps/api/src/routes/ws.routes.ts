import { randomUUID } from 'node:crypto';
import { wsClientEventSchema } from '@nos/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AppEnv } from '../config/env.js';
import {
  SESSION_COOKIE_NAME,
  type AuthService,
} from '../services/auth.service.js';
import type { RealtimeHub } from '../services/realtime.hub.js';

const WS_READY_STATE_OPEN = 1;

export interface WsRoutesOptions {
  env: AppEnv;
  authService: AuthService;
  realtimeHub: RealtimeHub;
}

function decodeRawMessage(rawData: Buffer | ArrayBuffer | Buffer[]): string {
  if (Buffer.isBuffer(rawData)) {
    return rawData.toString('utf8');
  }
  if (Array.isArray(rawData)) {
    return Buffer.concat(rawData).toString('utf8');
  }
  return Buffer.from(rawData).toString('utf8');
}

/**
 * Registers the authenticated WebSocket endpoint (`GET /api/ws`).
 * Validates Origin (in production, defending against CSWSH) and the
 * `nos_session` cookie via `authService.validateSession` BEFORE upgrade.
 */
export async function wsRoutes(
  app: FastifyInstance,
  opts: WsRoutesOptions,
): Promise<void> {
  async function authorizeWsUpgrade(
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> {
    const originHeader = request.headers.origin;
    if (
      opts.env.NODE_ENV === 'production' &&
      typeof originHeader === 'string' &&
      originHeader.length > 0
    ) {
      let originAllowed = false;
      try {
        originAllowed =
          new URL(originHeader).origin === new URL(opts.env.APP_URL).origin;
      } catch {
        originAllowed = false;
      }
      if (!originAllowed) {
        await reply.code(403).send({ error: 'Origem não autorizada' });
        return;
      }
    }

    const rawToken = request.cookies[SESSION_COOKIE_NAME];
    if (!rawToken) {
      await reply.code(401).send({ error: 'Não autenticado' });
      return;
    }

    const session = await opts.authService.validateSession(rawToken);
    if (!session) {
      await reply.code(401).send({ error: 'Não autenticado' });
      return;
    }

    request.authUser = session.user;
  }

  app.get(
    '/api/ws',
    {
      websocket: true,
      preHandler: authorizeWsUpgrade,
    },
    (socket, request) => {
      const user = request.authUser;
      if (!user) {
        socket.close(1008, 'Unauthorized');
        return;
      }

      const connId = randomUUID();
      const unregister = opts.realtimeHub.registerConnection(
        user,
        socket,
        connId,
      );

      socket.on('message', (rawData: Buffer | ArrayBuffer | Buffer[]) => {
        let json: unknown;
        try {
          json = JSON.parse(decodeRawMessage(rawData));
        } catch {
          return;
        }

        const parsed = wsClientEventSchema.safeParse(json);
        if (!parsed.success) {
          return;
        }

        const event = parsed.data;
        if (event.type === 'ping') {
          if (socket.readyState === WS_READY_STATE_OPEN) {
            try {
              socket.send(JSON.stringify({ type: 'pong' }));
            } catch {
              // Ignore closed socket errors on heartbeat reply.
            }
          }
          return;
        }

        if (event.type === 'chat_focus') {
          opts.realtimeHub.setChatFocused(user.id, connId, event.focused);
          return;
        }

        if (event.type === 'typing') {
          opts.realtimeHub.broadcastToOthers(user.id, {
            type: 'chat_typing',
            username: user.username,
            isTyping: event.isTyping,
          });
          opts.realtimeHub.onTyping?.(user, event.isTyping);
        }
      });

      socket.on('close', () => {
        unregister();
      });
      socket.on('error', () => {
        unregister();
      });
    },
  );
}
