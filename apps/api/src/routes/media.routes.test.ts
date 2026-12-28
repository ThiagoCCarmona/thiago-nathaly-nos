import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadEnv } from '../config/env.js';
import {
  createAuthService,
  SESSION_COOKIE_NAME,
} from '../services/auth.service.js';
import { createInMemoryAuthRepository } from '../services/auth.test-helpers.js';
import { createMediaService, MAX_MEDIA_BYTES } from '../services/media.service.js';
import { createInMemoryMediaRepository } from '../services/media.test-helpers.js';

const tempDirs: string[] = [];

function createTempUploadDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'nos-media-routes-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

function buildMultipartPayload(options: {
  boundary: string;
  fields?: Array<{ name: string; value: string }>;
  file?: { fieldname?: string; filename: string; contentType: string; data: Buffer };
  fileFirst?: boolean;
}): { payload: Buffer; contentType: string } {
  const chunks: Buffer[] = [];
  const pushFields = () => {
    for (const field of options.fields ?? []) {
      chunks.push(
        Buffer.from(
          `--${options.boundary}\r\n` +
            `Content-Disposition: form-data; name="${field.name}"\r\n\r\n` +
            `${field.value}\r\n`,
          'utf8',
        ),
      );
    }
  };
  const pushFile = () => {
    if (!options.file) return;
    chunks.push(
      Buffer.from(
        `--${options.boundary}\r\n` +
          `Content-Disposition: form-data; name="${options.file.fieldname ?? 'file'}"; filename="${options.file.filename}"\r\n` +
          `Content-Type: ${options.file.contentType}\r\n\r\n`,
        'utf8',
      ),
    );
    chunks.push(options.file.data);
    chunks.push(Buffer.from('\r\n', 'utf8'));
  };

  if (options.fileFirst) {
    pushFile();
    pushFields();
  } else {
    pushFields();
    pushFile();
  }
  chunks.push(Buffer.from(`--${options.boundary}--\r\n`, 'utf8'));

  return {
    payload: Buffer.concat(chunks),
    contentType: `multipart/form-data; boundary=${options.boundary}`,
  };
}

function cookiePair(setCookieHeader: string | string[] | undefined): string {
  const cookies = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  const sessionHeader = cookies.find((header) =>
    header.startsWith(`${SESSION_COOKIE_NAME}=`),
  );
  if (!sessionHeader) {
    throw new Error(`Missing ${SESSION_COOKIE_NAME} Set-Cookie header`);
  }
  return sessionHeader.split(';')[0] ?? sessionHeader;
}

async function setupApp() {
  const uploadDir = createTempUploadDir();
  const env = loadEnv({ NODE_ENV: 'test', UPLOAD_DIR: uploadDir });
  const authRepo = createInMemoryAuthRepository();
  const authService = createAuthService(authRepo);
  await authService.seedCoupleUsers({
    thiago: 'thiago-strong-password',
    nathaly: 'nathaly-strong-password',
  });

  const livePublicIds = new Set<string>();
  const mediaRepo = createInMemoryMediaRepository({
    checkPublicLink: (mediaId) => livePublicIds.has(mediaId),
  });
  const mediaService = createMediaService(mediaRepo, { uploadDir });

  const app = buildApp({
    env,
    authService,
    mediaService,
    checkDb: async () => true,
    logger: false,
  });

  const loginRes = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username: 'thiago', password: 'thiago-strong-password' },
  });
  const authCookie = cookiePair(loginRes.headers['set-cookie']);

  return { app, authCookie, mediaRepo, livePublicIds };
}

describe('Media routes', () => {
  it('POST /api/media/upload rejects unauthenticated calls with 401', async () => {
    const { app } = await setupApp();
    try {
      const png = await sharp({
        create: { width: 16, height: 16, channels: 3, background: { r: 1, g: 2, b: 3 } },
      })
        .png()
        .toBuffer();

      const { payload, contentType } = buildMultipartPayload({
        boundary: '----nos-test-unauth',
        fields: [{ name: 'scope', value: 'private_avatar' }],
        file: { filename: 'avatar.png', contentType: 'image/png', data: png },
      });

      const res = await app.inject({
        method: 'POST',
        url: '/api/media/upload',
        headers: { 'content-type': contentType },
        payload,
      });
      expect(res.statusCode).toBe(401);
    } finally {
      await app.close();
    }
  });

  it('uploads private_avatar (file before scope), serves 200 with nosniff to auth user, and 401 anonymously', async () => {
    const { app, authCookie } = await setupApp();
    try {
      const png = await sharp({
        create: { width: 64, height: 64, channels: 4, background: { r: 255, g: 77, b: 148, alpha: 1 } },
      })
        .png()
        .toBuffer();

      const { payload, contentType } = buildMultipartPayload({
        boundary: '----nos-test-avatar',
        fields: [{ name: 'scope', value: 'private_avatar' }],
        file: { filename: 'avatar.png', contentType: 'image/png', data: png },
        fileFirst: true,
      });

      const uploadRes = await app.inject({
        method: 'POST',
        url: '/api/media/upload',
        headers: { 'content-type': contentType, cookie: authCookie },
        payload,
      });
      expect(uploadRes.statusCode).toBe(201);
      const body = uploadRes.json() as {
        id: string;
        url: string;
        mimeType: string;
        width: number;
        height: number;
        sizeBytes: number;
      };
      expect(body.url).toBe(`/api/media/${body.id}`);
      expect(body.mimeType).toBe('image/webp');
      expect(body.width).toBe(512);
      expect(body.height).toBe(512);
      expect(body.sizeBytes).toBeGreaterThan(0);

      const authGet = await app.inject({
        method: 'GET',
        url: body.url,
        headers: { cookie: authCookie },
      });
      expect(authGet.statusCode).toBe(200);
      expect(authGet.headers['content-type']).toBe('image/webp');
      expect(authGet.headers['x-content-type-options']).toBe('nosniff');
      expect(authGet.headers['cache-control']).toBe('private, max-age=3600');
      expect(Number(authGet.headers['content-length'])).toBe(
        authGet.rawPayload.byteLength,
      );
      const servedMeta = await sharp(authGet.rawPayload).metadata();
      expect(servedMeta.format).toBe('webp');
      expect(servedMeta.exif).toBeUndefined();

      const anonGet = await app.inject({
        method: 'GET',
        url: body.url,
      });
      expect(anonGet.statusCode).toBe(401);
      expect(anonGet.headers['x-content-type-options']).toBe('nosniff');
    } finally {
      await app.close();
    }
  });

  it('serves post media publicly ONLY while live checkPublicLink returns true and revokes immediately when flipped', async () => {
    const { app, authCookie, livePublicIds } = await setupApp();
    try {
      const jpeg = await sharp({
        create: { width: 100, height: 80, channels: 3, background: { r: 56, g: 189, b: 248 } },
      })
        .jpeg()
        .toBuffer();

      const { payload, contentType } = buildMultipartPayload({
        boundary: '----nos-test-post',
        fields: [{ name: 'scope', value: 'post' }],
        file: { filename: 'photo.jpg', contentType: 'image/jpeg', data: jpeg },
      });

      const uploadRes = await app.inject({
        method: 'POST',
        url: '/api/media/upload',
        headers: { 'content-type': contentType, cookie: authCookie },
        payload,
      });
      expect(uploadRes.statusCode).toBe(201);
      const { id, url } = uploadRes.json() as { id: string; url: string };

      const beforePublic = await app.inject({ method: 'GET', url });
      expect(beforePublic.statusCode).toBe(401);

      livePublicIds.add(id);
      const whilePublic = await app.inject({ method: 'GET', url });
      expect(whilePublic.statusCode).toBe(200);
      expect(whilePublic.headers['x-content-type-options']).toBe('nosniff');
      expect(whilePublic.headers['cache-control']).toBe('public, max-age=300');

      livePublicIds.delete(id);
      const afterRevoke = await app.inject({ method: 'GET', url });
      expect(afterRevoke.statusCode).toBe(401);
    } finally {
      await app.close();
    }
  });

  it('rejects spoofed SVG with 400, invalid scope with 400, oversize upload with 413, and non-UUID/missing GET with 404', async () => {
    const { app, authCookie } = await setupApp();
    try {
      const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'utf8');
      const svgUpload = buildMultipartPayload({
        boundary: '----nos-test-svg',
        fields: [{ name: 'scope', value: 'post' }],
        file: { filename: 'evil.jpg', contentType: 'image/jpeg', data: svg },
      });
      const svgRes = await app.inject({
        method: 'POST',
        url: '/api/media/upload',
        headers: { 'content-type': svgUpload.contentType, cookie: authCookie },
        payload: svgUpload.payload,
      });
      expect(svgRes.statusCode).toBe(400);

      const badScopeUpload = buildMultipartPayload({
        boundary: '----nos-test-scope',
        fields: [{ name: 'scope', value: 'public_avatar' }],
        file: { filename: 'x.jpg', contentType: 'image/jpeg', data: svg },
      });
      const badScopeRes = await app.inject({
        method: 'POST',
        url: '/api/media/upload',
        headers: { 'content-type': badScopeUpload.contentType, cookie: authCookie },
        payload: badScopeUpload.payload,
      });
      expect(badScopeRes.statusCode).toBe(400);

      const bigUpload = buildMultipartPayload({
        boundary: '----nos-test-big',
        fields: [{ name: 'scope', value: 'post' }],
        file: {
          filename: 'huge.jpg',
          contentType: 'image/jpeg',
          data: Buffer.alloc(MAX_MEDIA_BYTES + 1024, 0x41),
        },
      });
      const bigRes = await app.inject({
        method: 'POST',
        url: '/api/media/upload',
        headers: { 'content-type': bigUpload.contentType, cookie: authCookie },
        payload: bigUpload.payload,
      });
      expect(bigRes.statusCode).toBe(413);

      const invalidIdRes = await app.inject({
        method: 'GET',
        url: '/api/media/not-a-uuid',
      });
      expect(invalidIdRes.statusCode).toBe(404);

      const missingIdRes = await app.inject({
        method: 'GET',
        url: `/api/media/${randomUUID()}`,
      });
      expect(missingIdRes.statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });

  it('serves live file size as Content-Length from opened FileHandle and returns 404 when backing file disappears', async () => {
    const { app, authCookie, mediaRepo } = await setupApp();
    try {
      const png = await sharp({
        create: { width: 24, height: 24, channels: 3, background: { r: 20, g: 30, b: 40 } },
      })
        .png()
        .toBuffer();
      const { payload, contentType } = buildMultipartPayload({
        boundary: '----nos-test-stat',
        fields: [{ name: 'scope', value: 'private_avatar' }],
        file: { filename: 'stat.png', contentType: 'image/png', data: png },
      });

      const uploadRes = await app.inject({
        method: 'POST',
        url: '/api/media/upload',
        headers: { 'content-type': contentType, cookie: authCookie },
        payload,
      });
      expect(uploadRes.statusCode).toBe(201);
      const { id, url, sizeBytes } = uploadRes.json() as {
        id: string;
        url: string;
        sizeBytes: number;
      };

      const existing = await mediaRepo.findMediaById(id);
      if (!existing) {
        throw new Error('Expected uploaded media record');
      }
      await mediaRepo.createMedia({
        id: existing.id,
        storagePath: existing.storagePath,
        mimeType: existing.mimeType,
        width: existing.width,
        height: existing.height,
        sizeBytes: 123456,
        ownerUserId: existing.ownerUserId,
        visibilityScope: existing.visibilityScope,
      });

      const getRes = await app.inject({
        method: 'GET',
        url,
        headers: { cookie: authCookie },
      });
      expect(getRes.statusCode).toBe(200);
      expect(Number(getRes.headers['content-length'])).toBe(sizeBytes);
      expect(getRes.rawPayload.byteLength).toBe(sizeBytes);

      await mediaRepo.createMedia({
        id: existing.id,
        storagePath: 'nonexistent-file.webp',
        mimeType: existing.mimeType,
        width: existing.width,
        height: existing.height,
        sizeBytes,
        ownerUserId: existing.ownerUserId,
        visibilityScope: existing.visibilityScope,
      });
      const goneRes = await app.inject({
        method: 'GET',
        url,
        headers: { cookie: authCookie },
      });
      expect(goneRes.statusCode).toBe(404);
      expect(goneRes.headers['x-content-type-options']).toBe('nosniff');
    } finally {
      await app.close();
    }
  });
});
