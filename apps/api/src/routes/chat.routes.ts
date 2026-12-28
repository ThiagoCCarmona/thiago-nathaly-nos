import { createChatMessageSchema } from '@nos/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../plugins/auth.plugin.js';
import {
  ChatValidationError,
  type ChatService,
} from '../services/chat.service.js';

const listMessagesQuerySchema = z.object({
  before: z.string().trim().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

const listMediaQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(60),
});

export interface ChatRoutesOptions {
  chatService: ChatService;
}

/**
 * Registers strictly private 1:1 couple chat routes (history, send with
 * `private_chat` photos, read receipts, and shared media gallery).
 */
export async function chatRoutes(
  app: FastifyInstance,
  opts: ChatRoutesOptions,
): Promise<void> {
  app.get(
    '/api/chat/messages',
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsedQuery = listMessagesQuerySchema.safeParse(request.query);
      if (!parsedQuery.success) {
        return reply
          .code(400)
          .send({ error: 'Parâmetros de paginação inválidos' });
      }

      try {
        const page = await opts.chatService.listMessages(parsedQuery.data);
        return reply.code(200).send(page);
      } catch (err: unknown) {
        if (err instanceof ChatValidationError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );

  app.post(
    '/api/chat/messages',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }

      const parsed = createChatMessageSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }

      try {
        const message = await opts.chatService.sendMessage(
          request.authUser,
          parsed.data,
        );
        return reply.code(201).send(message);
      } catch (err: unknown) {
        if (err instanceof ChatValidationError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );

  app.post(
    '/api/chat/read',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }

      const result = await opts.chatService.markPartnerMessagesRead(
        request.authUser,
      );
      return reply.code(200).send(result);
    },
  );

  app.get(
    '/api/chat/media',
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsedQuery = listMediaQuerySchema.safeParse(request.query);
      if (!parsedQuery.success) {
        return reply.code(400).send({ error: 'Limite de mídia inválido' });
      }

      const items = await opts.chatService.listSharedMedia(parsedQuery.data);
      return reply.code(200).send({ items });
    },
  );
}
