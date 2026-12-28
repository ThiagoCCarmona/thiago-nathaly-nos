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
import { createMediaService } from '../services/media.service.js';
import { createInMemoryMediaRepository } from '../services/media.test-helpers.js';
import { createTimelineService } from '../services/timeline.service.js';
import {
  createInMemoryTimelineRepository,
  type InMemoryTimelineRepository,
} from '../services/timeline.test-helpers.js';

const tempDirs: string[] = [];

function createTempUploadDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'nos-timeline-routes-'));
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
  scope: string;
  data: Buffer;
}): { payload: Buffer; contentType: string } {
  const payload = Buffer.concat([
    Buffer.from(
      `--${options.boundary}\r\n` +
        `Content-Disposition: form-data; name="scope"\r\n\r\n` +
        `${options.scope}\r\n` +
        `--${options.boundary}\r\n` +
        `Content-Disposition: form-data; name="file"; filename="photo.png"\r\n` +
        `Content-Type: image/png\r\n\r\n`,
      'utf8',
    ),
    options.data,
    Buffer.from(`\r\n--${options.boundary}--\r\n`, 'utf8'),
  ]);
  return {
    payload,
    contentType: `multipart/form-data; boundary=${options.boundary}`,
  };
}

function cookiePair(setCookieHeader: string | string[] | undefined): string {
  const headers = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  const found = headers.find((header) =>
    header.startsWith(`${SESSION_COOKIE_NAME}=`),
  );
  if (!found) {
    throw new Error(`Missing ${SESSION_COOKIE_NAME} Set-Cookie header`);
  }
  return found.split(';')[0] ?? found;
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

  let timelineRepoRef: InMemoryTimelineRepository | null = null;
  const mediaRepo = createInMemoryMediaRepository({
    checkPublicLink: (mediaId, scope) => {
      if (scope === 'timeline' && timelineRepoRef) {
        return timelineRepoRef.isMediaPubliclyLinked(mediaId);
      }
      return false;
    },
  });
  const mediaService = createMediaService(mediaRepo, { uploadDir });

  const timelineRepo = createInMemoryTimelineRepository({
    getUsers: () => authRepo.getUsers(),
    mediaRepo,
  });
  timelineRepoRef = timelineRepo;
  const timelineService = createTimelineService(timelineRepo, mediaRepo);

  const app = buildApp({
    env,
    authService,
    mediaService,
    timelineService,
    checkDb: async () => true,
    logger: false,
  });

  const login = async (username: 'thiago' | 'nathaly', password: string) => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username, password },
    });
    return cookiePair(res.headers['set-cookie']);
  };

  const thiagoCookie = await login('thiago', 'thiago-strong-password');
  const nathalyCookie = await login('nathaly', 'nathaly-strong-password');

  const uploadMedia = async (scope: string) => {
    const png = await sharp({
      create: {
        width: 48,
        height: 48,
        channels: 3,
        background: { r: 56, g: 189, b: 248 },
      },
    })
      .png()
      .toBuffer();
    const { payload, contentType } = buildMultipartPayload({
      boundary: `----nos-${randomUUID()}`,
      scope,
      data: png,
    });
    const res = await app.inject({
      method: 'POST',
      url: '/api/media/upload',
      headers: { 'content-type': contentType, cookie: thiagoCookie },
      payload,
    });
    expect(res.statusCode).toBe(201);
    return res.json() as { id: string; url: string };
  };

  return {
    app,
    timelineRepo,
    timelineService,
    thiagoCookie,
    nathalyCookie,
    uploadMedia,
  };
}

describe('Couple timeline routes', () => {
  it('returns 401 for unauthenticated access to /api/timeline routes', async () => {
    const { app } = await setupApp();
    try {
      const fakeId = randomUUID();
      expect((await app.inject({ method: 'GET', url: '/api/timeline' })).statusCode).toBe(
        401,
      );
      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/api/timeline',
            payload: { title: 'Teste', eventDate: '2025-05-10' },
          })
        ).statusCode,
      ).toBe(401);
      expect(
        (
          await app.inject({
            method: 'PATCH',
            url: `/api/timeline/${fakeId}`,
            payload: { isPublic: true },
          })
        ).statusCode,
      ).toBe(401);
      expect(
        (await app.inject({ method: 'DELETE', url: `/api/timeline/${fakeId}` }))
          .statusCode,
      ).toBe(401);
    } finally {
      await app.close();
    }
  });

  it('supports CRUD sorted reverse-chronologically by eventDate with live media visibility and public DTO stripping', async () => {
    const { app, timelineService, thiagoCookie, nathalyCookie, uploadMedia } =
      await setupApp();
    try {
      const photo = await uploadMedia('timeline');

      const itemOld = await app.inject({
        method: 'POST',
        url: '/api/timeline',
        headers: { cookie: thiagoCookie },
        payload: {
          title: 'Primeiro café',
          description: 'Onde tudo começou',
          eventDate: '2023-02-14',
          locationName: 'Curitiba',
          lat: -25.4284,
          lng: -49.2733,
          mediaIds: [photo.id],
          isPublic: false,
        },
      });
      expect(itemOld.statusCode).toBe(201);
      const oldCreated = itemOld.json();
      expect(oldCreated.media[0]?.id).toBe(photo.id);
      expect(oldCreated.lat).toBeCloseTo(-25.4284);
      expect(oldCreated.lng).toBeCloseTo(-49.2733);

      // Private timeline photo denied to anonymous callers
      expect((await app.inject({ method: 'GET', url: photo.url })).statusCode).toBe(401);

      const itemNew = await app.inject({
        method: 'POST',
        url: '/api/timeline',
        headers: { cookie: nathalyCookie },
        payload: {
          title: 'Viagem para Florianópolis',
          description: 'Pôr do sol na praia',
          eventDate: '2025-11-20',
          locationName: 'Florianópolis',
          lat: -27.5954,
          lng: -48.548,
          mediaIds: [],
          isPublic: true,
        },
      });
      expect(itemNew.statusCode).toBe(201);

      const itemMid = await app.inject({
        method: 'POST',
        url: '/api/timeline',
        headers: { cookie: thiagoCookie },
        payload: {
          title: 'Aniversário de 1 ano',
          eventDate: '2024-02-14',
          isPublic: false,
        },
      });
      expect(itemMid.statusCode).toBe(201);

      const listRes = await app.inject({
        method: 'GET',
        url: '/api/timeline',
        headers: { cookie: thiagoCookie },
      });
      expect(listRes.statusCode).toBe(200);
      const items = listRes.json().items as Array<{
        id: string;
        eventDate: string;
        title: string;
      }>;
      expect(items.map((item) => item.eventDate)).toEqual([
        '2025-11-20',
        '2024-02-14',
        '2023-02-14',
      ]);

      // Nathaly publishes Thiago's old item -> photo becomes publicly accessible
      const patchRes = await app.inject({
        method: 'PATCH',
        url: `/api/timeline/${oldCreated.id}`,
        headers: { cookie: nathalyCookie },
        payload: { isPublic: true, locationName: 'Centro, Curitiba' },
      });
      expect(patchRes.statusCode).toBe(200);
      expect(patchRes.json().isPublic).toBe(true);
      expect(patchRes.json().locationName).toBe('Centro, Curitiba');
      expect((await app.inject({ method: 'GET', url: photo.url })).statusCode).toBe(200);

      // listPublicTimeline omits private item, strips username/author/isPublic
      const publicTimeline = await timelineService.listPublicTimeline();
      expect(publicTimeline).toHaveLength(2);
      expect(publicTimeline.map((item) => item.eventDate)).toEqual([
        '2025-11-20',
        '2023-02-14',
      ]);
      expect(Object.keys(publicTimeline[0]!).sort()).toEqual([
        'authorDisplayName',
        'createdAt',
        'description',
        'eventDate',
        'id',
        'lat',
        'lng',
        'locationName',
        'media',
        'title',
      ]);

      // Flipping back to private immediately revokes media access
      const hideRes = await app.inject({
        method: 'PATCH',
        url: `/api/timeline/${oldCreated.id}`,
        headers: { cookie: thiagoCookie },
        payload: { isPublic: false },
      });
      expect(hideRes.statusCode).toBe(200);
      expect((await app.inject({ method: 'GET', url: photo.url })).statusCode).toBe(401);

      // Delete removes item
      const delRes = await app.inject({
        method: 'DELETE',
        url: `/api/timeline/${oldCreated.id}`,
        headers: { cookie: nathalyCookie },
      });
      expect(delRes.statusCode).toBe(200);
      expect(
        (
          await app.inject({
            method: 'DELETE',
            url: `/api/timeline/${oldCreated.id}`,
            headers: { cookie: nathalyCookie },
          })
        ).statusCode,
      ).toBe(404);

      const afterDelete = await app.inject({
        method: 'GET',
        url: '/api/timeline',
        headers: { cookie: thiagoCookie },
      });
      expect(afterDelete.json().items).toHaveLength(2);
    } finally {
      await app.close();
    }
  });

  it('rejects wrong-scope media (400), invalid lat/lng (400), and returns 404 on non-UUID IDs', async () => {
    const { app, thiagoCookie, uploadMedia } = await setupApp();
    try {
      const avatar = await uploadMedia('private_avatar');
      const postPhoto = await uploadMedia('post');

      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/api/timeline',
            headers: { cookie: thiagoCookie },
            payload: {
              title: 'Avatar indevido',
              eventDate: '2025-01-01',
              mediaIds: [avatar.id],
            },
          })
        ).statusCode,
      ).toBe(400);

      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/api/timeline',
            headers: { cookie: thiagoCookie },
            payload: {
              title: 'Foto de post',
              eventDate: '2025-01-01',
              mediaIds: [postPhoto.id],
            },
          })
        ).statusCode,
      ).toBe(400);

      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/api/timeline',
            headers: { cookie: thiagoCookie },
            payload: {
              title: 'Coordenada inválida',
              eventDate: '2025-01-01',
              lat: 99,
            },
          })
        ).statusCode,
      ).toBe(400);

      expect(
        (
          await app.inject({
            method: 'PATCH',
            url: '/api/timeline/not-a-uuid',
            headers: { cookie: thiagoCookie },
            payload: { title: 'Oops' },
          })
        ).statusCode,
      ).toBe(404);

      expect(
        (
          await app.inject({
            method: 'DELETE',
            url: '/api/timeline/not-a-uuid',
            headers: { cookie: thiagoCookie },
          })
        ).statusCode,
      ).toBe(404);
    } finally {
      await app.close();
    }
  });
});
