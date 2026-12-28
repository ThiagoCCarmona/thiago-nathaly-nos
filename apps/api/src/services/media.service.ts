import { randomUUID } from 'node:crypto';
import {
  mkdir,
  open,
  rename,
  unlink,
  writeFile,
  type FileHandle,
} from 'node:fs/promises';
import path from 'node:path';
import type { AuthUser } from '@nos/shared';
import { and, eq } from 'drizzle-orm';
import sharp from 'sharp';
import { z } from 'zod';
import type { AppDatabase } from '../db/client.js';
import {
  coupleSettings,
  mediaFiles,
  postMedia,
  posts,
  timelineItems,
  timelineMedia,
  type MediaVisibilityScope,
} from '../db/schema.js';

export const MAX_MEDIA_BYTES = 10 * 1024 * 1024;

export const MEDIA_VISIBILITY_SCOPES = [
  'public_cover',
  'post',
  'timeline',
  'private_avatar',
  'private_frame',
  'private_chat',
] as const satisfies readonly MediaVisibilityScope[];

export const mediaVisibilityScopeSchema = z.enum(MEDIA_VISIBILITY_SCOPES);

const ALLOWED_SHARP_FORMATS = new Set(['jpeg', 'png', 'webp']);
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

export function isPrivateMediaScope(scope: MediaVisibilityScope): boolean {
  return (
    scope === 'private_avatar' ||
    scope === 'private_frame' ||
    scope === 'private_chat'
  );
}

export class MediaValidationError extends Error {
  readonly statusCode: 400 | 413;

  constructor(statusCode: 400 | 413, message: string) {
    super(message);
    this.name = 'MediaValidationError';
    this.statusCode = statusCode;
  }
}

export interface MediaRecord {
  id: string;
  storagePath: string;
  mimeType: string;
  width: number | null;
  height: number | null;
  sizeBytes: number;
  ownerUserId: string | null;
  visibilityScope: MediaVisibilityScope;
  createdAt: Date;
}

export interface CreateMediaRecordInput {
  id: string;
  storagePath: string;
  mimeType: string;
  width: number | null;
  height: number | null;
  sizeBytes: number;
  ownerUserId: string | null;
  visibilityScope: MediaVisibilityScope;
}

export interface MediaRepository {
  createMedia(record: CreateMediaRecordInput): Promise<MediaRecord>;
  findMediaById(id: string): Promise<MediaRecord | null>;
  deleteMedia(id: string): Promise<void>;
  isMediaPubliclyAccessible(
    mediaId: string,
    scope: MediaVisibilityScope,
  ): Promise<boolean>;
}

export type ResolveMediaReadResult =
  | {
      record: MediaRecord;
      absolutePath: string;
      fileHandle: FileHandle;
      size: number;
      isPublicCache: boolean;
    }
  | { denied: 401 | 404 };

export interface MediaService {
  uploadImage(input: {
    buffer: Buffer;
    declaredMime: string;
    scope: MediaVisibilityScope;
    ownerUserId: string;
  }): Promise<MediaRecord>;
  resolveMediaForRead(
    mediaId: string,
    viewer: AuthUser | null,
  ): Promise<ResolveMediaReadResult>;
  deleteMediaFile(mediaId: string): Promise<void>;
}

export interface MediaServiceOptions {
  uploadDir: string;
}

function isMissingOrUnreadableFileError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null || !('code' in err)) {
    return false;
  }
  const code = (err as { code?: unknown }).code;
  return (
    code === 'ENOENT' ||
    code === 'EACCES' ||
    code === 'EISDIR' ||
    code === 'ENOTDIR'
  );
}

function resolveInsideUploadDir(uploadDir: string, storagePath: string): string {
  if (!storagePath || storagePath.includes('\0') || path.isAbsolute(storagePath)) {
    throw new Error('Invalid media storage path');
  }
  const resolvedRoot = path.resolve(uploadDir);
  const resolvedTarget = path.resolve(resolvedRoot, storagePath);
  const rel = path.relative(resolvedRoot, resolvedTarget);
  if (!rel || rel === '.' || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error('Media path escapes UPLOAD_DIR');
  }
  return resolvedTarget;
}

async function processImageBuffer(
  buffer: Buffer,
  scope: MediaVisibilityScope,
): Promise<{
  data: Buffer;
  ext: 'png' | 'webp';
  mimeType: 'image/png' | 'image/webp';
  width: number;
  height: number;
}> {
  let metadata: sharp.Metadata;
  try {
    metadata = await sharp(buffer).metadata();
  } catch {
    throw new MediaValidationError(
      400,
      'Arquivo de imagem inválido ou não suportado',
    );
  }

  if (!metadata.format || !ALLOWED_SHARP_FORMATS.has(metadata.format)) {
    throw new MediaValidationError(
      400,
      'Formato não suportado. Envie JPEG, PNG ou WebP',
    );
  }

  try {
    // `.rotate()` applies EXIF orientation to pixels; omitting `.withMetadata()`
    // strips all EXIF, GPS, IPTC, and XMP metadata from the output buffer.
    if (scope === 'private_frame') {
      const processed = await sharp(buffer)
        .rotate()
        .resize(512, 512, {
          fit: 'contain',
          background: { r: 0, g: 0, b: 0, alpha: 0 },
        })
        .ensureAlpha()
        .png({ compressionLevel: 9 })
        .toBuffer({ resolveWithObject: true });

      return {
        data: processed.data,
        ext: 'png',
        mimeType: 'image/png',
        width: processed.info.width,
        height: processed.info.height,
      };
    }

    if (scope === 'private_avatar') {
      const processed = await sharp(buffer)
        .rotate()
        .resize(512, 512, { fit: 'cover' })
        .webp({ quality: 84 })
        .toBuffer({ resolveWithObject: true });

      return {
        data: processed.data,
        ext: 'webp',
        mimeType: 'image/webp',
        width: processed.info.width,
        height: processed.info.height,
      };
    }

    const processed = await sharp(buffer)
      .rotate()
      .resize(1920, 1920, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true });

    return {
      data: processed.data,
      ext: 'webp',
      mimeType: 'image/webp',
      width: processed.info.width,
      height: processed.info.height,
    };
  } catch {
    throw new MediaValidationError(
      400,
      'Não foi possível processar a imagem enviada',
    );
  }
}

/** PostgreSQL-backed MediaRepository powered by Drizzle ORM. */
export function createPgMediaRepository(db: AppDatabase): MediaRepository {
  return {
    async createMedia(record: CreateMediaRecordInput): Promise<MediaRecord> {
      const [row] = await db
        .insert(mediaFiles)
        .values({
          id: record.id,
          storagePath: record.storagePath,
          mimeType: record.mimeType,
          width: record.width,
          height: record.height,
          sizeBytes: record.sizeBytes,
          ownerUserId: record.ownerUserId,
          visibilityScope: record.visibilityScope,
        })
        .returning({
          id: mediaFiles.id,
          storagePath: mediaFiles.storagePath,
          mimeType: mediaFiles.mimeType,
          width: mediaFiles.width,
          height: mediaFiles.height,
          sizeBytes: mediaFiles.sizeBytes,
          ownerUserId: mediaFiles.ownerUserId,
          visibilityScope: mediaFiles.visibilityScope,
          createdAt: mediaFiles.createdAt,
        });

      if (!row) {
        throw new Error('Failed to create media record');
      }
      return row;
    },

    async findMediaById(id: string): Promise<MediaRecord | null> {
      if (!isUuid(id)) {
        return null;
      }
      const [row] = await db
        .select({
          id: mediaFiles.id,
          storagePath: mediaFiles.storagePath,
          mimeType: mediaFiles.mimeType,
          width: mediaFiles.width,
          height: mediaFiles.height,
          sizeBytes: mediaFiles.sizeBytes,
          ownerUserId: mediaFiles.ownerUserId,
          visibilityScope: mediaFiles.visibilityScope,
          createdAt: mediaFiles.createdAt,
        })
        .from(mediaFiles)
        .where(eq(mediaFiles.id, id))
        .limit(1);

      return row ?? null;
    },

    async deleteMedia(id: string): Promise<void> {
      if (!isUuid(id)) {
        return;
      }
      await db.delete(mediaFiles).where(eq(mediaFiles.id, id));
    },

    async isMediaPubliclyAccessible(
      mediaId: string,
      scope: MediaVisibilityScope,
    ): Promise<boolean> {
      if (isPrivateMediaScope(scope) || !isUuid(mediaId)) {
        return false;
      }

      if (scope === 'public_cover') {
        const [row] = await db
          .select({ id: coupleSettings.id })
          .from(coupleSettings)
          .where(eq(coupleSettings.publicCoverMediaId, mediaId))
          .limit(1);
        return Boolean(row);
      }

      if (scope === 'post') {
        const [row] = await db
          .select({ postId: postMedia.postId })
          .from(postMedia)
          .innerJoin(posts, eq(postMedia.postId, posts.id))
          .where(and(eq(postMedia.mediaId, mediaId), eq(posts.isPublic, true)))
          .limit(1);
        return Boolean(row);
      }

      if (scope === 'timeline') {
        const [row] = await db
          .select({ timelineItemId: timelineMedia.timelineItemId })
          .from(timelineMedia)
          .innerJoin(
            timelineItems,
            eq(timelineMedia.timelineItemId, timelineItems.id),
          )
          .where(
            and(
              eq(timelineMedia.mediaId, mediaId),
              eq(timelineItems.isPublic, true),
            ),
          )
          .limit(1);
        return Boolean(row);
      }

      return false;
    },
  };
}

/**
 * Creates the secure media service that validates real image bytes with sharp,
 * auto-orients and strips EXIF/GPS metadata, stores atomically inside uploadDir,
 * and enforces live visibility checks on every read.
 */
export function createMediaService(
  repo: MediaRepository,
  options: MediaServiceOptions,
): MediaService {
  const { uploadDir } = options;

  return {
    async uploadImage(input): Promise<MediaRecord> {
      const parsedScope = mediaVisibilityScopeSchema.safeParse(input.scope);
      if (!parsedScope.success) {
        throw new MediaValidationError(400, 'Escopo de mídia inválido');
      }
      if (input.buffer.byteLength === 0) {
        throw new MediaValidationError(400, 'Arquivo de imagem vazio');
      }
      if (input.buffer.byteLength > MAX_MEDIA_BYTES) {
        throw new MediaValidationError(413, 'Arquivo excede o limite de 10 MB');
      }

      const processed = await processImageBuffer(input.buffer, parsedScope.data);
      const id = randomUUID();
      const storagePath = `${id}.${processed.ext}`;
      const targetPath = resolveInsideUploadDir(uploadDir, storagePath);
      const tmpPath = resolveInsideUploadDir(
        uploadDir,
        `.${id}.${randomUUID()}.tmp`,
      );

      await mkdir(uploadDir, { recursive: true });
      await writeFile(tmpPath, processed.data);
      try {
        await rename(tmpPath, targetPath);
      } catch (err) {
        await unlink(tmpPath).catch(() => {});
        throw err;
      }

      try {
        return await repo.createMedia({
          id,
          storagePath,
          mimeType: processed.mimeType,
          width: processed.width,
          height: processed.height,
          sizeBytes: processed.data.byteLength,
          ownerUserId: input.ownerUserId,
          visibilityScope: parsedScope.data,
        });
      } catch (err) {
        await unlink(targetPath).catch(() => {});
        throw err;
      }
    },

    async resolveMediaForRead(
      mediaId: string,
      viewer: AuthUser | null,
    ): Promise<ResolveMediaReadResult> {
      if (!isUuid(mediaId)) {
        return { denied: 404 };
      }

      const record = await repo.findMediaById(mediaId);
      if (!record) {
        return { denied: 404 };
      }

      let isPublicCache = false;
      if (isPrivateMediaScope(record.visibilityScope)) {
        if (!viewer) {
          return { denied: 401 };
        }
      } else if (!viewer) {
        const isPublic = await repo.isMediaPubliclyAccessible(
          record.id,
          record.visibilityScope,
        );
        if (!isPublic) {
          return { denied: 401 };
        }
        isPublicCache = true;
      }

      let absolutePath: string;
      try {
        absolutePath = resolveInsideUploadDir(uploadDir, record.storagePath);
      } catch {
        return { denied: 404 };
      }

      let fileHandle: FileHandle;
      try {
        fileHandle = await open(absolutePath, 'r');
      } catch (err: unknown) {
        if (isMissingOrUnreadableFileError(err)) {
          return { denied: 404 };
        }
        throw err;
      }

      let size: number;
      try {
        const stats = await fileHandle.stat();
        if (!stats.isFile()) {
          await fileHandle.close().catch(() => {});
          return { denied: 404 };
        }
        size = stats.size;
      } catch (err: unknown) {
        await fileHandle.close().catch(() => {});
        if (isMissingOrUnreadableFileError(err)) {
          return { denied: 404 };
        }
        throw err;
      }

      return { record, absolutePath, fileHandle, size, isPublicCache };
    },

    async deleteMediaFile(mediaId: string): Promise<void> {
      if (!isUuid(mediaId)) {
        return;
      }
      const record = await repo.findMediaById(mediaId);
      if (!record) {
        return;
      }
      await repo.deleteMedia(record.id);

      try {
        const absolutePath = resolveInsideUploadDir(uploadDir, record.storagePath);
        await unlink(absolutePath);
      } catch {
        // Missing files or rejected paths should not fail after DB removal.
      }
    },
  };
}
