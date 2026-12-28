import type { ReadStream } from 'node:fs';
import multipart from '@fastify/multipart';
import type { FastifyInstance } from 'fastify';
import { requireAuth, resolveAuth } from '../plugins/auth.plugin.js';
import {
  MAX_MEDIA_BYTES,
  mediaVisibilityScopeSchema,
  MediaValidationError,
  type MediaService,
} from '../services/media.service.js';

export interface MediaRoutesOptions {
  mediaService: MediaService;
}

function getErrorCode(err: unknown): string | undefined {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

function getErrorStatusCode(err: unknown): number | undefined {
  if (typeof err === 'object' && err !== null && 'statusCode' in err) {
    const status = (err as { statusCode?: unknown }).statusCode;
    return typeof status === 'number' ? status : undefined;
  }
  return undefined;
}

/**
 * Registers authenticated media upload (multipart + sharp EXIF stripping) and
 * scope-checked media serving routes. @fastify/multipart stays encapsulated here.
 */
export async function mediaRoutes(
  app: FastifyInstance,
  opts: MediaRoutesOptions,
): Promise<void> {
  await app.register(multipart, {
    limits: {
      fileSize: MAX_MEDIA_BYTES,
      files: 1,
    },
  });

  app.post(
    '/api/media/upload',
    { preHandler: requireAuth },
    async (request, reply) => {
      if (!request.authUser) {
        return reply.code(401).send({ error: 'Não autenticado' });
      }
      if (!request.isMultipart()) {
        return reply
          .code(400)
          .send({ error: 'Envie o arquivo via multipart/form-data' });
      }

      let fileBuffer: Buffer | null = null;
      let declaredMime = 'application/octet-stream';
      let rawScope: string | undefined;

      try {
        for await (const part of request.parts()) {
          if (part.type === 'file') {
            if (part.fieldname !== 'file' || fileBuffer !== null) {
              part.file.resume();
              return reply
                .code(400)
                .send({ error: 'Envie apenas um arquivo no campo "file"' });
            }
            const chunkBuffer = await part.toBuffer();
            if (part.file.truncated) {
              return reply
                .code(413)
                .send({ error: 'Arquivo excede o limite de 10 MB' });
            }
            fileBuffer = chunkBuffer;
            declaredMime = part.mimetype;
          } else if (part.fieldname === 'scope') {
            rawScope =
              typeof part.value === 'string' ? part.value : String(part.value);
          }
        }
      } catch (err: unknown) {
        const code = getErrorCode(err);
        const status = getErrorStatusCode(err);
        if (
          code === 'FST_REQ_FILE_TOO_LARGE' ||
          code === 'FST_FILES_LIMIT' ||
          status === 413
        ) {
          return reply
            .code(413)
            .send({ error: 'Arquivo excede o limite de 10 MB' });
        }
        return reply.code(400).send({ error: 'Envio multipart inválido' });
      }

      const parsedScope = mediaVisibilityScopeSchema.safeParse(rawScope);
      if (!parsedScope.success) {
        return reply.code(400).send({ error: 'Escopo de mídia inválido' });
      }
      if (!fileBuffer) {
        return reply.code(400).send({ error: 'Arquivo de imagem obrigatório' });
      }

      try {
        const record = await opts.mediaService.uploadImage({
          buffer: fileBuffer,
          declaredMime,
          scope: parsedScope.data,
          ownerUserId: request.authUser.id,
        });

        return reply.code(201).send({
          id: record.id,
          url: `/api/media/${record.id}`,
          mimeType: record.mimeType,
          width: record.width,
          height: record.height,
          sizeBytes: record.sizeBytes,
        });
      } catch (err: unknown) {
        if (err instanceof MediaValidationError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/media/:id',
    { preHandler: resolveAuth },
    async (request, reply) => {
      reply.header('X-Content-Type-Options', 'nosniff');

      const result = await opts.mediaService.resolveMediaForRead(
        request.params.id,
        request.authUser,
      );
      if ('denied' in result) {
        if (result.denied === 401) {
          return reply.code(401).send({ error: 'Não autenticado' });
        }
        return reply.code(404).send({ error: 'Mídia não encontrada' });
      }

      let stream: ReadStream;
      try {
        reply.header(
          'Cache-Control',
          result.isPublicCache ? 'public, max-age=300' : 'private, max-age=3600',
        );
        reply.header('Content-Length', result.size);
        stream = result.fileHandle.createReadStream();
      } catch (err: unknown) {
        await result.fileHandle.close().catch(() => {});
        throw err;
      }
      return reply.code(200).type(result.record.mimeType).send(stream);
    },
  );
}
