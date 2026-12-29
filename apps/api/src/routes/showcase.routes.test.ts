import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { APP_DOMAIN } from '@nos/shared';
import Fastify from 'fastify';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../app.js';
import { loadEnv } from '../config/env.js';
import {
  createAuthService,
  SESSION_COOKIE_NAME,
} from '../services/auth.service.js';
import { createInMemoryAuthRepository } from '../services/auth.test-helpers.js';
import { createMediaService } from '../services/media.service.js';
import { createInMemoryMediaRepository } from '../services/media.test-helpers.js';
import {
  createPostsService,
  VISITOR_COOKIE_NAME,
} from '../services/posts.service.js';
import {
  createInMemoryPostsRepository,
  type InMemoryPostsRepository,
} from '../services/posts.test-helpers.js';
import { createShowcaseService } from '../services/showcase.service.js';
import {
  createInMemoryShowcaseRepository,
  type InMemoryShowcaseRepository,
} from '../services/showcase.test-helpers.js';
import { createTimelineService } from '../services/timeline.service.js';
import {
  createInMemoryTimelineRepository,
  type InMemoryTimelineRepository,
} from '../services/timeline.test-helpers.js';
import { spaRoutes } from './spa.routes.js';

const tempDirs: string[] = [];

function createTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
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

function getSetCookies(header: string | string[] | undefined): string[] {
  if (!header) return [];
  return Array.isArray(header) ? header : [header];
}

function extractCookieHeader(
  setCookieHeader: string | string[] | undefined,
  cookieName: string,
): string | null {
  return (
    getSetCookies(setCookieHeader).find((header) =>
      header.startsWith(`${cookieName}=`),
    ) ?? null
  );
}

function cookiePair(setCookie: string): string {
  return setCookie.split(';')[0] ?? setCookie;
}

function collectObjectKeys(value: unknown, keys: Set<string> = new Set()): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) {
      collectObjectKeys(item, keys);
    }
  } else if (value !== null && typeof value === 'object') {
    for (const [key, nested] of Object.entries(value)) {
      keys.add(key);
      collectObjectKeys(nested, keys);
    }
  }
  return keys;
}

function createSpaDistDir(html: string): string {
  const distDir = createTempDir('nos-spa-dist-');
  mkdirSync(path.join(distDir, 'assets'), { recursive: true });
  writeFileSync(path.join(distDir, 'index.html'), html, 'utf8');
  writeFileSync(
    path.join(distDir, 'assets', 'app.js'),
    'console.log("ok");',
    'utf8',
  );
  return distDir;
}

async function setupApp(opts: { webDistDir?: string } = {}) {
  const uploadDir = createTempDir('nos-showcase-uploads-');
  const env = loadEnv({ NODE_ENV: 'test', UPLOAD_DIR: uploadDir });

  const authRepo = createInMemoryAuthRepository();
  const authService = createAuthService(authRepo);
  await authService.seedCoupleUsers({
    thiago: 'thiago-strong-password',
    nathaly: 'nathaly-strong-password',
  });

  let postsRepoRef: InMemoryPostsRepository | null = null;
  let timelineRepoRef: InMemoryTimelineRepository | null = null;
  let showcaseRepoRef: InMemoryShowcaseRepository | null = null;

  const mediaRepo = createInMemoryMediaRepository({
    checkPublicLink: (mediaId, scope) => {
      if (scope === 'post' && postsRepoRef) {
        return postsRepoRef.isMediaPubliclyLinked(mediaId);
      }
      if (scope === 'timeline' && timelineRepoRef) {
        return timelineRepoRef.isMediaPubliclyLinked(mediaId);
      }
      if (scope === 'public_cover' && showcaseRepoRef) {
        return showcaseRepoRef.isMediaPubliclyLinked(mediaId);
      }
      return false;
    },
  });
  const mediaService = createMediaService(mediaRepo, { uploadDir });

  let extraPrivateUserFields: Record<string, unknown> = {};
  const getUsersWithAvatars = () =>
    authRepo.getUsers().map((user) => ({ ...user, ...extraPrivateUserFields }));

  const postsRepo = createInMemoryPostsRepository({
    getUsers: getUsersWithAvatars,
    mediaRepo,
  });
  postsRepoRef = postsRepo;
  const postsService = createPostsService(postsRepo, mediaRepo);

  const timelineRepo = createInMemoryTimelineRepository({
    getUsers: getUsersWithAvatars,
    mediaRepo,
  });
  timelineRepoRef = timelineRepo;
  const timelineService = createTimelineService(timelineRepo, mediaRepo);

  const showcaseRepo = createInMemoryShowcaseRepository();
  showcaseRepoRef = showcaseRepo;
  const showcaseService = createShowcaseService(showcaseRepo, {
    mediaRepo,
    postsService,
    timelineService,
  });

  const app = buildApp({
    env,
    authService,
    mediaService,
    postsService,
    timelineService,
    showcaseService,
    webDistDir: opts.webDistDir,
    checkDb: async () => true,
    logger: false,
  });

  const login = async (username: 'thiago' | 'nathaly', password: string) => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username, password },
    });
    const setCookie = extractCookieHeader(
      res.headers['set-cookie'],
      SESSION_COOKIE_NAME,
    );
    if (!setCookie) {
      throw new Error(`Missing session cookie for ${username}`);
    }
    return cookiePair(setCookie);
  };

  const thiagoCookie = await login('thiago', 'thiago-strong-password');
  const nathalyCookie = await login('nathaly', 'nathaly-strong-password');

  const uploadMedia = async (scope: string) => {
    const png = await sharp({
      create: {
        width: 48,
        height: 48,
        channels: 3,
        background: { r: 255, g: 77, b: 148 },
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

  const setPrivateUserFields = (fields: Record<string, unknown>) => {
    extraPrivateUserFields = fields;
  };

  return {
    app,
    env,
    setPrivateUserFields,
    thiagoCookie,
    nathalyCookie,
    uploadMedia,
  };
}

describe('Showcase, Counters, Settings & Dynamic OpenGraph routes', () => {
  it('requires authentication on /api/settings and /api/counters routes', async () => {
    const { app } = await setupApp();
    try {
      const fakeId = randomUUID();
      expect((await app.inject({ method: 'GET', url: '/api/settings' })).statusCode).toBe(
        401,
      );
      expect(
        (
          await app.inject({
            method: 'PATCH',
            url: '/api/settings',
            payload: { publicSubtitle: 'Oi' },
          })
        ).statusCode,
      ).toBe(401);
      expect((await app.inject({ method: 'GET', url: '/api/counters' })).statusCode).toBe(
        401,
      );
      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/api/counters',
            payload: {
              title: 'Teste',
              mode: 'count_up',
              referenceDate: '2024-01-01',
            },
          })
        ).statusCode,
      ).toBe(401);
      expect(
        (
          await app.inject({
            method: 'PATCH',
            url: `/api/counters/${fakeId}`,
            payload: { title: 'Editado' },
          })
        ).statusCode,
      ).toBe(401);
      expect(
        (
          await app.inject({
            method: 'POST',
            url: `/api/counters/${fakeId}/reset`,
          })
        ).statusCode,
      ).toBe(401);
      expect(
        (await app.inject({ method: 'DELETE', url: `/api/counters/${fakeId}` }))
          .statusCode,
      ).toBe(401);
    } finally {
      await app.close();
    }
  });

  it('manages settings with live cover visibility and rejects private_avatar or post media IDs (400)', async () => {
    const { app, thiagoCookie, uploadMedia } = await setupApp();
    try {
      const cover = await uploadMedia('public_cover');
      const avatar = await uploadMedia('private_avatar');
      const postPhoto = await uploadMedia('post');

      // Unlinked public_cover media is denied to anonymous viewers
      expect((await app.inject({ method: 'GET', url: cover.url })).statusCode).toBe(401);

      expect(
        (
          await app.inject({
            method: 'PATCH',
            url: '/api/settings',
            headers: { cookie: thiagoCookie },
            payload: { publicCoverMediaId: avatar.id },
          })
        ).statusCode,
      ).toBe(400);

      expect(
        (
          await app.inject({
            method: 'PATCH',
            url: '/api/settings',
            headers: { cookie: thiagoCookie },
            payload: { publicCoverMediaId: postPhoto.id },
          })
        ).statusCode,
      ).toBe(400);

      expect(
        (
          await app.inject({
            method: 'PATCH',
            url: '/api/settings',
            headers: { cookie: thiagoCookie },
            payload: { publicCoverMediaId: randomUUID() },
          })
        ).statusCode,
      ).toBe(400);

      const patchRes = await app.inject({
        method: 'PATCH',
        url: '/api/settings',
        headers: { cookie: thiagoCookie },
        payload: {
          publicCoverMediaId: cover.id,
          publicSubtitle: 'Thiago & Nathaly',
          regionCity: 'Curitiba',
        },
      });
      expect(patchRes.statusCode).toBe(200);
      expect(patchRes.json()).toEqual({
        publicCoverMediaId: cover.id,
        publicCoverUrl: cover.url,
        publicSubtitle: 'Thiago & Nathaly',
        regionCity: 'Curitiba',
      });

      // Linked cover is now accessible publicly
      expect((await app.inject({ method: 'GET', url: cover.url })).statusCode).toBe(200);

      const getRes = await app.inject({
        method: 'GET',
        url: '/api/settings',
        headers: { cookie: thiagoCookie },
      });
      expect(getRes.statusCode).toBe(200);
      expect(getRes.json().publicCoverUrl).toBe(cover.url);

      // Clearing cover immediately revokes anonymous access
      const clearRes = await app.inject({
        method: 'PATCH',
        url: '/api/settings',
        headers: { cookie: thiagoCookie },
        payload: { publicCoverMediaId: null },
      });
      expect(clearRes.statusCode).toBe(200);
      expect((await app.inject({ method: 'GET', url: cover.url })).statusCode).toBe(401);
    } finally {
      await app.close();
    }
  });

  it('supports counter CRUD, resets since_reset to today (days === 0), and rejects count_up reset with 400', async () => {
    const { app, thiagoCookie } = await setupApp();
    try {
      const countUpRes = await app.inject({
        method: 'POST',
        url: '/api/counters',
        headers: { cookie: thiagoCookie },
        payload: {
          title: 'Juntos',
          mode: 'count_up',
          referenceDate: '2023-02-14',
          accentColor: 'pink',
          isPublic: true,
          sortOrder: 0,
        },
      });
      expect(countUpRes.statusCode).toBe(201);
      const countUp = countUpRes.json() as { id: string; days: number };
      expect(countUp.days).toBeGreaterThan(0);

      const sinceResetRes = await app.inject({
        method: 'POST',
        url: '/api/counters',
        headers: { cookie: thiagoCookie },
        payload: {
          title: 'Sem pizza',
          mode: 'since_reset',
          referenceDate: '2025-01-01',
          accentColor: 'green',
          isPublic: true,
          sortOrder: 1,
        },
      });
      expect(sinceResetRes.statusCode).toBe(201);
      const sinceReset = sinceResetRes.json() as { id: string; days: number };
      expect(sinceReset.days).toBeGreaterThan(0);

      const privateCounterRes = await app.inject({
        method: 'POST',
        url: '/api/counters',
        headers: { cookie: thiagoCookie },
        payload: {
          title: 'Segredo',
          mode: 'countdown',
          referenceDate: '2030-01-01',
          accentColor: 'blue',
          isPublic: false,
          sortOrder: 2,
        },
      });
      expect(privateCounterRes.statusCode).toBe(201);

      const listRes = await app.inject({
        method: 'GET',
        url: '/api/counters',
        headers: { cookie: thiagoCookie },
      });
      expect(listRes.statusCode).toBe(200);
      expect(listRes.json().counters).toHaveLength(3);

      // Resetting count_up or countdown returns 400
      expect(
        (
          await app.inject({
            method: 'POST',
            url: `/api/counters/${countUp.id}/reset`,
            headers: { cookie: thiagoCookie },
          })
        ).statusCode,
      ).toBe(400);
      expect(
        (
          await app.inject({
            method: 'POST',
            url: `/api/counters/${privateCounterRes.json().id}/reset`,
            headers: { cookie: thiagoCookie },
          })
        ).statusCode,
      ).toBe(400);

      // Resetting since_reset sets referenceDate to today UTC -> days === 0
      const resetRes = await app.inject({
        method: 'POST',
        url: `/api/counters/${sinceReset.id}/reset`,
        headers: { cookie: thiagoCookie },
      });
      expect(resetRes.statusCode).toBe(200);
      const todayUtc = new Date().toISOString().slice(0, 10);
      expect(resetRes.json()).toMatchObject({
        id: sinceReset.id,
        referenceDate: todayUtc,
        days: 0,
      });

      // Missing and non-UUID IDs -> 404
      expect(
        (
          await app.inject({
            method: 'POST',
            url: `/api/counters/${randomUUID()}/reset`,
            headers: { cookie: thiagoCookie },
          })
        ).statusCode,
      ).toBe(404);
      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/api/counters/not-a-uuid/reset',
            headers: { cookie: thiagoCookie },
          })
        ).statusCode,
      ).toBe(404);

      const patchRes = await app.inject({
        method: 'PATCH',
        url: `/api/counters/${sinceReset.id}`,
        headers: { cookie: thiagoCookie },
        payload: { title: 'Sem doce', accentColor: 'pink' },
      });
      expect(patchRes.statusCode).toBe(200);
      expect(patchRes.json().title).toBe('Sem doce');

      const delRes = await app.inject({
        method: 'DELETE',
        url: `/api/counters/${sinceReset.id}`,
        headers: { cookie: thiagoCookie },
      });
      expect(delRes.statusCode).toBe(200);
      expect(
        (
          await app.inject({
            method: 'DELETE',
            url: `/api/counters/${sinceReset.id}`,
            headers: { cookie: thiagoCookie },
          })
        ).statusCode,
      ).toBe(404);
    } finally {
      await app.close();
    }
  });

  it('serves GET /api/public/showcase with only public items, zero avatar fields, no visitor cookie minting, and likedByMe matching voterKey', async () => {
    const {
      app,
      setPrivateUserFields,
      thiagoCookie,
      nathalyCookie,
      uploadMedia,
    } = await setupApp();
    try {
      // Simulate partner users having private avatars and active frames set
      const privateAvatar = await uploadMedia('private_avatar');
      setPrivateUserFields({
        avatarMediaId: privateAvatar.id,
        avatarUrl: privateAvatar.url,
        activeFrame: { id: randomUUID(), name: 'Neon Rosa' },
      });

      const cover = await uploadMedia('public_cover');
      await app.inject({
        method: 'PATCH',
        url: '/api/settings',
        headers: { cookie: thiagoCookie },
        payload: {
          publicCoverMediaId: cover.id,
          publicSubtitle: 'Nossos melhores dias',
          regionCity: 'Curitiba',
        },
      });

      await app.inject({
        method: 'POST',
        url: '/api/counters',
        headers: { cookie: thiagoCookie },
        payload: {
          title: 'Dias juntos',
          mode: 'count_up',
          referenceDate: '2023-02-14',
          isPublic: true,
        },
      });
      await app.inject({
        method: 'POST',
        url: '/api/counters',
        headers: { cookie: thiagoCookie },
        payload: {
          title: 'Contador privado',
          mode: 'count_up',
          referenceDate: '2024-01-01',
          isPublic: false,
        },
      });

      const pubPostRes = await app.inject({
        method: 'POST',
        url: '/api/posts',
        headers: { cookie: thiagoCookie },
        payload: { content: 'Post público', isPublic: true },
      });
      const pubPostId = pubPostRes.json().id as string;
      await app.inject({
        method: 'POST',
        url: '/api/posts',
        headers: { cookie: thiagoCookie },
        payload: { content: 'Post privado', isPublic: false },
      });

      await app.inject({
        method: 'POST',
        url: '/api/timeline',
        headers: { cookie: nathalyCookie },
        payload: {
          title: 'Viagem pública',
          eventDate: '2025-05-01',
          isPublic: true,
        },
      });
      await app.inject({
        method: 'POST',
        url: '/api/timeline',
        headers: { cookie: nathalyCookie },
        payload: {
          title: 'Nota privada',
          eventDate: '2025-06-01',
          isPublic: false,
        },
      });

      // Unauthenticated GET does not mint nos_visitor cookie and strips private fields
      const anonRes = await app.inject({
        method: 'GET',
        url: '/api/public/showcase',
      });
      expect(anonRes.statusCode).toBe(200);
      expect(
        extractCookieHeader(anonRes.headers['set-cookie'], VISITOR_COOKIE_NAME),
      ).toBeNull();

      const anonBody = anonRes.json() as {
        publicCoverUrl: string | null;
        publicSubtitle: string | null;
        counters: Array<{ title: string; isPublic: boolean }>;
        posts: Array<{ id: string; likedByMe: boolean; likeCount: number }>;
        timeline: Array<{ title: string }>;
      };
      expect(anonBody.publicCoverUrl).toBe(cover.url);
      expect(anonBody.publicSubtitle).toBe('Nossos melhores dias');
      expect(anonBody.counters.map((c) => c.title)).toEqual(['Dias juntos']);
      expect(anonBody.counters.every((c) => c.isPublic)).toBe(true);
      expect(anonBody.posts).toHaveLength(1);
      expect(anonBody.posts[0]?.likedByMe).toBe(false);
      expect(anonBody.timeline.map((t) => t.title)).toEqual(['Viagem pública']);

      const allKeys = collectObjectKeys(anonBody);
      for (const forbidden of [
        'avatarUrl',
        'avatarMediaId',
        'activeFrame',
        'username',
        'regionCity',
        'publicCoverMediaId',
      ]) {
        expect(allKeys.has(forbidden)).toBe(false);
      }

      // Anonymous visitor likes the post -> cookie works on GET /api/public/showcase (including uppercase UUID normalization)
      const likeRes = await app.inject({
        method: 'POST',
        url: `/api/posts/${pubPostId}/like`,
      });
      const visitorSetCookie = extractCookieHeader(
        likeRes.headers['set-cookie'],
        VISITOR_COOKIE_NAME,
      );
      expect(visitorSetCookie).not.toBeNull();
      const visitorPair = cookiePair(visitorSetCookie!);
      const visitorUuid = visitorPair.slice(`${VISITOR_COOKIE_NAME}=`.length);

      const visitorRes = await app.inject({
        method: 'GET',
        url: '/api/public/showcase',
        headers: { cookie: `${VISITOR_COOKIE_NAME}=${visitorUuid.toUpperCase()}` },
      });
      expect(visitorRes.statusCode).toBe(200);
      expect(visitorRes.json().posts[0]).toMatchObject({
        id: pubPostId,
        likeCount: 1,
        likedByMe: true,
      });

      // Malformed cookie does not mint a new cookie and leaves likedByMe false
      const badCookieRes = await app.inject({
        method: 'GET',
        url: '/api/public/showcase',
        headers: { cookie: `${VISITOR_COOKIE_NAME}=not-a-uuid` },
      });
      expect(badCookieRes.statusCode).toBe(200);
      expect(
        extractCookieHeader(badCookieRes.headers['set-cookie'], VISITOR_COOKIE_NAME),
      ).toBeNull();
      expect(badCookieRes.json().posts[0]?.likedByMe).toBe(false);

      // Authenticated partner likes post -> likedByMe true for that partner, false for the other
      await app.inject({
        method: 'POST',
        url: `/api/posts/${pubPostId}/like`,
        headers: { cookie: nathalyCookie },
      });
      const nathalyRes = await app.inject({
        method: 'GET',
        url: '/api/public/showcase',
        headers: { cookie: nathalyCookie },
      });
      expect(nathalyRes.json().posts[0]).toMatchObject({
        likeCount: 2,
        likedByMe: true,
      });
      const thiagoRes = await app.inject({
        method: 'GET',
        url: '/api/public/showcase',
        headers: { cookie: thiagoCookie },
      });
      expect(thiagoRes.json().posts[0]).toMatchObject({
        likeCount: 2,
        likedByMe: false,
      });
    } finally {
      await app.close();
    }
  });

  it('injects HTML-escaped dynamic og:description and og:image on BOTH GET / and GET /index.html via buildApp', async () => {
    const distDir = createSpaDistDir(
      '<!doctype html><html><head><title>Nós</title><meta content="old desc" property="og:description" /></head><body><div id="root"></div></body></html>',
    );
    const { app, thiagoCookie, uploadMedia } = await setupApp({
      webDistDir: distDir,
    });
    try {
      const cover = await uploadMedia('public_cover');
      const trickySubtitle = `Amor & Paz "sempre" 'nos' <script>alert(1)</script> $&`;
      await app.inject({
        method: 'PATCH',
        url: '/api/settings',
        headers: { cookie: thiagoCookie },
        payload: {
          publicCoverMediaId: cover.id,
          publicSubtitle: trickySubtitle,
        },
      });

      const expectedDesc =
        'Amor &amp; Paz &quot;sempre&quot; &#39;nos&#39; &lt;script&gt;alert(1)&lt;/script&gt; $&amp;';
      const expectedImage = `https://${APP_DOMAIN}/api/media/${cover.id}`;

      for (const route of ['/', '/index.html', '/feed']) {
        const res = await app.inject({ method: 'GET', url: route });
        expect(res.statusCode).toBe(200);
        expect(res.headers['content-type']).toContain('text/html');
        expect(res.headers['cache-control']).toBe('no-cache');
        expect(res.body).toContain(
          `<meta property="og:description" content="${expectedDesc}" />`,
        );
        expect(res.body).not.toContain('old desc');
        expect(res.body).not.toContain('<script>alert(1)</script>');
        expect(res.body).toContain(
          `<meta property="og:image" content="${expectedImage}" />`,
        );
      }

      // Static assets remain served normally
      const assetRes = await app.inject({ method: 'GET', url: '/assets/app.js' });
      expect(assetRes.statusCode).toBe(200);
      expect(assetRes.body).toContain('console.log("ok")');
    } finally {
      await app.close();
    }
  });

  it('replaces existing og:image cleanly and falls back gracefully when getPublicOgMeta throws', async () => {
    const distDir = createSpaDistDir(
      "<!doctype html><html><head><title>Nós</title><meta property='og:image' content='https://example.com/old.png'></head><body></body></html>",
    );
    const env = loadEnv({
      NODE_ENV: 'test',
      UPLOAD_DIR: createTempDir('nos-spa-uploads-'),
    });

    const getPublicOgMeta = vi
      .fn()
      .mockResolvedValueOnce({
        description: 'Nova descrição',
        imageUrl: 'https://nos.tccodes.com.br/api/media/abc?x=1&y="2"',
      })
      .mockRejectedValueOnce(new Error('db down'));

    const app = Fastify({ logger: false });
    await app.register(spaRoutes, {
      env,
      webDistDir: distDir,
      getPublicOgMeta,
    });

    try {
      const okRes = await app.inject({ method: 'GET', url: '/index.html' });
      expect(okRes.statusCode).toBe(200);
      expect(okRes.headers['cache-control']).toBe('no-cache');
      expect(okRes.body).toContain(
        '<meta property="og:description" content="Nova descrição" />',
      );
      expect(okRes.body).toContain(
        '<meta property="og:image" content="https://nos.tccodes.com.br/api/media/abc?x=1&amp;y=&quot;2&quot;" />',
      );
      expect(okRes.body).not.toContain('example.com/old.png');

      const fallbackRes = await app.inject({ method: 'GET', url: '/' });
      expect(fallbackRes.statusCode).toBe(200);
      expect(fallbackRes.headers['cache-control']).toBe('no-cache');
      expect(fallbackRes.body).toContain('property="og:title"');
      expect(fallbackRes.body).toContain('https://example.com/old.png');
    } finally {
      await app.close();
    }
  });

  it('persists and toggles showInCalendar on counters with default true', async () => {
    const { app, thiagoCookie } = await setupApp();
    try {
      const createDefault = await app.inject({
        method: 'POST',
        url: '/api/counters',
        headers: { cookie: thiagoCookie },
        payload: {
          title: 'Dias juntos',
          mode: 'count_up',
          referenceDate: '2024-06-12',
        },
      });
      expect(createDefault.statusCode).toBe(201);
      const created = createDefault.json<{ id: string; showInCalendar: boolean }>();
      expect(created.showInCalendar).toBe(true);

      const patchHide = await app.inject({
        method: 'PATCH',
        url: `/api/counters/${created.id}`,
        headers: { cookie: thiagoCookie },
        payload: { showInCalendar: false },
      });
      expect(patchHide.statusCode).toBe(200);
      expect(patchHide.json<{ showInCalendar: boolean }>().showInCalendar).toBe(false);

      const createHidden = await app.inject({
        method: 'POST',
        url: '/api/counters',
        headers: { cookie: thiagoCookie },
        payload: {
          title: 'Contador interno',
          mode: 'countdown',
          referenceDate: '2026-08-01',
          showInCalendar: false,
        },
      });
      expect(createHidden.statusCode).toBe(201);
      expect(createHidden.json<{ showInCalendar: boolean }>().showInCalendar).toBe(false);
    } finally {
      await app.close();
    }
  });
});
