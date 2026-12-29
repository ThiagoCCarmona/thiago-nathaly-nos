import {
  createAvatarFrameSchema,
  updateAvatarFrameSchema,
  updatePartnerAvatarSchema,
  usernameSchema,
} from '@nos/shared';
import type { FastifyInstance } from 'fastify';
import { requireAuth } from '../plugins/auth.plugin.js';
import {
  AvatarNotFoundError,
  AvatarValidationError,
  type AvatarService,
} from '../services/avatar.service.js';

export interface AvatarRoutesOptions {
  avatarService: AvatarService;
}

/**
 * Registers strictly private avatar profile and Frame Studio routes.
 * Every endpoint enforces `requireAuth`; either partner may update either profile.
 */
export async function avatarRoutes(
  app: FastifyInstance,
  opts: AvatarRoutesOptions,
): Promise<void> {
  app.get(
    '/api/avatars/profiles',
    { preHandler: requireAuth },
    async (_request, reply) => {
      const profiles = await opts.avatarService.listPartnerProfiles();
      return reply.code(200).send({ profiles });
    },
  );

  app.patch<{ Params: { username: string } }>(
    '/api/avatars/profiles/:username',
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsedUsername = usernameSchema.safeParse(request.params.username);
      if (!parsedUsername.success) {
        return reply.code(404).send({ error: 'Perfil não encontrado' });
      }

      const parsedBody = updatePartnerAvatarSchema.safeParse(request.body);
      if (!parsedBody.success) {
        return reply.code(400).send({
          error: parsedBody.error.issues[0]?.message ?? 'Dados inválidos',
        });
      }

      try {
        const profile = await opts.avatarService.updatePartnerAvatar(
          parsedUsername.data,
          parsedBody.data,
        );
        return reply.code(200).send(profile);
      } catch (err: unknown) {
        if (err instanceof AvatarValidationError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        if (err instanceof AvatarNotFoundError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );

  app.get(
    '/api/avatars/frames',
    { preHandler: requireAuth },
    async (_request, reply) => {
      const frames = await opts.avatarService.listFrames();
      return reply.code(200).send({ frames });
    },
  );

  app.post(
    '/api/avatars/frames',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }

      const parsed = createAvatarFrameSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }

      try {
        const frame = await opts.avatarService.createCustomFrame(
          request.authUser.id,
          parsed.data,
        );
        return reply.code(201).send(frame);
      } catch (err: unknown) {
        if (err instanceof AvatarValidationError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );

  app.patch<{ Params: { id: string } }>(
    '/api/avatars/frames/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsed = updateAvatarFrameSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' });
      }

      try {
        const frame = await opts.avatarService.updateCustomFrame(
          request.params.id,
          parsed.data,
        );
        return reply.code(200).send(frame);
      } catch (err: unknown) {
        if (
          err instanceof AvatarValidationError ||
          err instanceof AvatarNotFoundError
        ) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/avatars/frames/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      const result = await opts.avatarService.deleteCustomFrame(
        request.params.id,
      );
      if (result === 'not_found') {
        return reply.code(404).send({ error: 'Moldura não encontrada' });
      }
      if (result === 'cannot_delete_preset') {
        return reply
          .code(400)
          .send({ error: 'Molduras padrão não podem ser removidas' });
      }
      return reply.code(200).send({ ok: true });
    },
  );
}
