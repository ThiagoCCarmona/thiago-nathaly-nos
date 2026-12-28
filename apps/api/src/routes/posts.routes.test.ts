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
import {
  createPostsService,
  VISITOR_COOKIE_NAME,
} from '../services/posts.service.js';
import {
  createInMemoryPostsRepository,
  type InMemoryPostsRepository,
} from '../services/posts.test-helpers.js';

const tempDirs: string[] = [];

function createTempUploadDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'nos-posts-routes-'));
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
  const found = getSetCookies(setCookieHeader).find((header) =>
    header.startsWith(`${cookieName}=`),
  );
  return found ?? null;
}

function cookiePair(setCookie: string): string {
  return setCookie.split(';')[0] ?? setCookie;
}

async function createSamplePng(): Promise<Buffer> {
  return sharp({
    create: {
      width: 64,
      height: 48,
      channels: 3,
      background: { r: 255, g: 77, b: 148 },
    },
  })
    .png()
    .toBuffer();
}

async function setupApp(overrides: {
  env?: NodeJS.ProcessEnv;
  likeRateLimit?: { max: number; timeWindow: string | number };
} = {}) {
  const uploadDir = createTempUploadDir();
  const env = loadEnv({
    NODE_ENV: 'test',
    UPLOAD_DIR: uploadDir,
    ...overrides.env,
  });

  const authRepo = createInMemoryAuthRepository();
  const authService = createAuthService(authRepo);
  await authService.seedCoupleUsers({
    thiago: 'thiago-strong-password',
    nathaly: 'nathaly-strong-password',
  });

  let postsRepoRef: InMemoryPostsRepository | null = null;
  const mediaRepo = createInMemoryMediaRepository({
    checkPublicLink: (mediaId, scope) => {
      if (scope === 'post' && postsRepoRef) {
        return postsRepoRef.isMediaPubliclyLinked(mediaId);
      }
      return false;
    },
  });
  const mediaService = createMediaService(mediaRepo, { uploadDir });

  const postsRepo = createInMemoryPostsRepository({
    getUsers: () => authRepo.getUsers(),
    mediaRepo,
  });
  postsRepoRef = postsRepo;
  const postsService = createPostsService(postsRepo, mediaRepo);

  const app = buildApp({
    env,
    authService,
    mediaService,
    postsService,
    likeRateLimit: overrides.likeRateLimit,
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

  const uploadMedia = async (scope: string, cookie = thiagoCookie) => {
    const { payload, contentType } = buildMultipartPayload({
      boundary: `----nos-${randomUUID()}`,
      scope,
      data: await createSamplePng(),
    });
    const res = await app.inject({
      method: 'POST',
      url: '/api/media/upload',
      headers: { 'content-type': contentType, cookie },
      payload,
    });
    expect(res.statusCode).toBe(201);
    return res.json() as { id: string; url: string };
  };

  return {
    app,
    env,
    authRepo,
    mediaRepo,
    postsRepo,
    postsService,
    thiagoCookie,
    nathalyCookie,
    uploadMedia,
  };
}

describe('Posts & Anonymous Likes routes', () => {
  it('requires authentication on /api/posts CRUD routes', async () => {
    const { app } = await setupApp();
    try {
      const fakeId = randomUUID();
      expect((await app.inject({ method: 'GET', url: '/api/posts' })).statusCode).toBe(401);
      expect(
        (await app.inject({ method: 'POST', url: '/api/posts', payload: { content: 'oi' } }))
          .statusCode,
      ).toBe(401);
      expect(
        (
          await app.inject({
            method: 'PATCH',
            url: `/api/posts/${fakeId}`,
            payload: { isPublic: true },
          })
        ).statusCode,
      ).toBe(401);
      expect(
        (await app.inject({ method: 'DELETE', url: `/api/posts/${fakeId}` })).statusCode,
      ).toBe(401);
    } finally {
      await app.close();
    }
  });

  it('flips live media access 401 -> 200 -> 401 as partners toggle post isPublic', async () => {
    const { app, thiagoCookie, nathalyCookie, uploadMedia } = await setupApp();
    try {
      const photo = await uploadMedia('post', thiagoCookie);

      // Thiago creates a private post with the photo
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/posts',
        headers: { cookie: thiagoCookie },
        payload: {
          content: 'Nosso jantar especial',
          mediaIds: [photo.id],
          isPublic: false,
        },
      });
      expect(createRes.statusCode).toBe(201);
      const created = createRes.json() as {
        id: string;
        isPublic: boolean;
        author: { username: string; displayName: string };
        media: Array<{ id: string; url: string }>;
        likeCount: number;
        likedByMe: boolean;
      };
      expect(created.isPublic).toBe(false);
      expect(created.author.username).toBe('thiago');
      expect(created.media).toHaveLength(1);
      expect(created.media[0]?.id).toBe(photo.id);
      expect(created.media[0]?.url).toBe(`/api/media/${photo.id}`);
      expect(created.likeCount).toBe(0);
      expect(created.likedByMe).toBe(false);

      // Unauthenticated GET /api/media/:photoId MUST return 401 while post is private
      expect((await app.inject({ method: 'GET', url: photo.url })).statusCode).toBe(401);

      // Nathaly (the other partner) flips isPublic -> true
      const publishRes = await app.inject({
        method: 'PATCH',
        url: `/api/posts/${created.id}`,
        headers: { cookie: nathalyCookie },
        payload: { isPublic: true },
      });
      expect(publishRes.statusCode).toBe(200);
      expect(publishRes.json().isPublic).toBe(true);

      // Unauthenticated GET /api/media/:photoId MUST now return 200
      const publicMediaRes = await app.inject({ method: 'GET', url: photo.url });
      expect(publicMediaRes.statusCode).toBe(200);
      expect(publicMediaRes.headers['x-content-type-options']).toBe('nosniff');

      // Thiago flips isPublic -> false; revocation MUST be immediate
      const unpublishRes = await app.inject({
        method: 'PATCH',
        url: `/api/posts/${created.id}`,
        headers: { cookie: thiagoCookie },
        payload: { isPublic: false },
      });
      expect(unpublishRes.statusCode).toBe(200);
      expect(unpublishRes.json().isPublic).toBe(false);

      expect((await app.inject({ method: 'GET', url: photo.url })).statusCode).toBe(401);
    } finally {
      await app.close();
    }
  });

  it('rejects attaching private_avatar or timeline media IDs or missing IDs to a post (400)', async () => {
    const { app, thiagoCookie, uploadMedia } = await setupApp();
    try {
      const avatar = await uploadMedia('private_avatar');
      const timelinePhoto = await uploadMedia('timeline');
      const validPostPhoto = await uploadMedia('post');

      const avatarRes = await app.inject({
        method: 'POST',
        url: '/api/posts',
        headers: { cookie: thiagoCookie },
        payload: { content: 'Tentando anexar avatar', mediaIds: [avatar.id] },
      });
      expect(avatarRes.statusCode).toBe(400);

      const timelineRes = await app.inject({
        method: 'POST',
        url: '/api/posts',
        headers: { cookie: thiagoCookie },
        payload: { content: 'Foto de timeline', mediaIds: [timelinePhoto.id] },
      });
      expect(timelineRes.statusCode).toBe(400);

      const missingRes = await app.inject({
        method: 'POST',
        url: '/api/posts',
        headers: { cookie: thiagoCookie },
        payload: { content: 'Inexistente', mediaIds: [randomUUID()] },
      });
      expect(missingRes.statusCode).toBe(400);

      const createOk = await app.inject({
        method: 'POST',
        url: '/api/posts',
        headers: { cookie: thiagoCookie },
        payload: { content: 'Post válido', mediaIds: [validPostPhoto.id] },
      });
      expect(createOk.statusCode).toBe(201);
      const postId = createOk.json().id as string;

      // PATCH also rejects wrong-scope media and prevents emptying both content & media
      const patchBadMedia = await app.inject({
        method: 'PATCH',
        url: `/api/posts/${postId}`,
        headers: { cookie: thiagoCookie },
        payload: { mediaIds: [avatar.id] },
      });
      expect(patchBadMedia.statusCode).toBe(400);

      const patchEmpty = await app.inject({
        method: 'PATCH',
        url: `/api/posts/${postId}`,
        headers: { cookie: thiagoCookie },
        payload: { content: '   ', mediaIds: [] },
      });
      expect(patchEmpty.statusCode).toBe(400);
    } finally {
      await app.close();
    }
  });

  it('supports anonymous cookie like toggling (0 -> 1 -> 0) and independent visitors, plus authenticated likes', async () => {
    const { app, thiagoCookie, nathalyCookie, postsService } = await setupApp();
    try {
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/posts',
        headers: { cookie: thiagoCookie },
        payload: { content: 'Dia de praia', isPublic: true },
      });
      expect(createRes.statusCode).toBe(201);
      const postId = createRes.json().id as string;

      // First anonymous like mints HttpOnly nos_visitor cookie
      const like1 = await app.inject({
        method: 'POST',
        url: `/api/posts/${postId}/like`,
      });
      expect(like1.statusCode).toBe(200);
      expect(like1.json()).toEqual({ liked: true, likeCount: 1 });
      const visitor1Header = extractCookieHeader(
        like1.headers['set-cookie'],
        VISITOR_COOKIE_NAME,
      );
      expect(visitor1Header).not.toBeNull();
      expect(visitor1Header!).toMatch(/HttpOnly/i);
      expect(visitor1Header!).toMatch(/SameSite=Lax/i);
      expect(visitor1Header!).toMatch(/Path=\//i);
      expect(visitor1Header!).toMatch(/Max-Age=31536000/i);
      expect(visitor1Header!).not.toMatch(/;\s*Secure/i);
      const visitor1Cookie = cookiePair(visitor1Header!);

      // Repeating with same cookie toggles off (1 -> 0)
      const unlike1 = await app.inject({
        method: 'POST',
        url: `/api/posts/${postId}/like`,
        headers: { cookie: visitor1Cookie },
      });
      expect(unlike1.statusCode).toBe(200);
      expect(unlike1.json()).toEqual({ liked: false, likeCount: 0 });
      expect(
        extractCookieHeader(unlike1.headers['set-cookie'], VISITOR_COOKIE_NAME),
      ).toBeNull();

      // Visitor 1 likes again (0 -> 1)
      const relike1 = await app.inject({
        method: 'POST',
        url: `/api/posts/${postId}/like`,
        headers: { cookie: visitor1Cookie },
      });
      expect(relike1.statusCode).toBe(200);
      expect(relike1.json()).toEqual({ liked: true, likeCount: 1 });

      // Uppercase visitor UUID normalizes to lowercase and toggles the same voterKey
      const visitor1Uuid = visitor1Cookie.slice(`${VISITOR_COOKIE_NAME}=`.length);
      const upperVisitorCookie = `${VISITOR_COOKIE_NAME}=${visitor1Uuid.toUpperCase()}`;
      const upperUnlike1 = await app.inject({
        method: 'POST',
        url: `/api/posts/${postId}/like`,
        headers: { cookie: upperVisitorCookie },
      });
      expect(upperUnlike1.statusCode).toBe(200);
      expect(upperUnlike1.json()).toEqual({ liked: false, likeCount: 0 });
      expect(
        extractCookieHeader(
          upperUnlike1.headers['set-cookie'],
          VISITOR_COOKIE_NAME,
        ),
      ).toBeNull();

      const upperRelike1 = await app.inject({
        method: 'POST',
        url: `/api/posts/${postId}/like`,
        headers: { cookie: upperVisitorCookie },
      });
      expect(upperRelike1.statusCode).toBe(200);
      expect(upperRelike1.json()).toEqual({ liked: true, likeCount: 1 });

      // Different anonymous visitor increments independently (1 -> 2)
      const like2 = await app.inject({
        method: 'POST',
        url: `/api/posts/${postId}/like`,
      });
      expect(like2.statusCode).toBe(200);
      expect(like2.json()).toEqual({ liked: true, likeCount: 2 });
      const visitor2Header = extractCookieHeader(
        like2.headers['set-cookie'],
        VISITOR_COOKIE_NAME,
      );
      expect(visitor2Header).not.toBeNull();
      expect(cookiePair(visitor2Header!)).not.toBe(visitor1Cookie);

      // Authenticated user likes using user:<id> without minting nos_visitor
      const nathalyLike = await app.inject({
        method: 'POST',
        url: `/api/posts/${postId}/like`,
        headers: { cookie: nathalyCookie },
      });
      expect(nathalyLike.statusCode).toBe(200);
      expect(nathalyLike.json()).toEqual({ liked: true, likeCount: 3 });
      expect(
        extractCookieHeader(nathalyLike.headers['set-cookie'], VISITOR_COOKIE_NAME),
      ).toBeNull();

      // listPublicPosts strips username / avatar fields / isPublic / updatedAt
      const publicPosts = await postsService.listPublicPosts(`visitor:${visitor1Uuid}`);
      expect(publicPosts).toHaveLength(1);
      expect(Object.keys(publicPosts[0]!).sort()).toEqual([
        'authorDisplayName',
        'content',
        'createdAt',
        'id',
        'likeCount',
        'likedByMe',
        'media',
      ]);
      expect(publicPosts[0]).toMatchObject({
        id: postId,
        authorDisplayName: 'Thiago',
        content: 'Dia de praia',
        likeCount: 3,
        likedByMe: true,
      });
    } finally {
      await app.close();
    }
  });

  it('sets Secure on nos_visitor cookie in production and returns 404 without cookie for private/missing/non-UUID posts', async () => {
    const { app, thiagoCookie } = await setupApp({
      env: {
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://nos:nos@db:5432/nos',
        SESSION_SECRET: 's'.repeat(32),
        ENCRYPTION_KEY: 'e'.repeat(32),
      },
    });
    try {
      const privateRes = await app.inject({
        method: 'POST',
        url: '/api/posts',
        headers: { cookie: thiagoCookie },
        payload: { content: 'Segredo nosso', isPublic: false },
      });
      const privateId = privateRes.json().id as string;

      const publicRes = await app.inject({
        method: 'POST',
        url: '/api/posts',
        headers: { cookie: thiagoCookie },
        payload: { content: 'Público', isPublic: true },
      });
      const publicId = publicRes.json().id as string;

      // Unauthenticated like on private post -> 404, no cookie minted
      const anonPrivateLike = await app.inject({
        method: 'POST',
        url: `/api/posts/${privateId}/like`,
      });
      expect(anonPrivateLike.statusCode).toBe(404);
      expect(
        extractCookieHeader(anonPrivateLike.headers['set-cookie'], VISITOR_COOKIE_NAME),
      ).toBeNull();

      // Missing and non-UUID IDs -> 404, no cookie minted
      const missingLike = await app.inject({
        method: 'POST',
        url: `/api/posts/${randomUUID()}/like`,
      });
      expect(missingLike.statusCode).toBe(404);
      expect(
        extractCookieHeader(missingLike.headers['set-cookie'], VISITOR_COOKIE_NAME),
      ).toBeNull();

      const badUuidLike = await app.inject({
        method: 'POST',
        url: '/api/posts/not-a-uuid/like',
      });
      expect(badUuidLike.statusCode).toBe(404);
      expect(
        extractCookieHeader(badUuidLike.headers['set-cookie'], VISITOR_COOKIE_NAME),
      ).toBeNull();

      // Malformed non-UUID nos_visitor cookie on private post -> 404, no cookie minted
      const badCookiePrivate = await app.inject({
        method: 'POST',
        url: `/api/posts/${privateId}/like`,
        headers: { cookie: `${VISITOR_COOKIE_NAME}=not-a-uuid` },
      });
      expect(badCookiePrivate.statusCode).toBe(404);
      expect(
        extractCookieHeader(
          badCookiePrivate.headers['set-cookie'],
          VISITOR_COOKIE_NAME,
        ),
      ).toBeNull();

      // Valid public post in production mints Secure HttpOnly cookie
      const anonPublicLike = await app.inject({
        method: 'POST',
        url: `/api/posts/${publicId}/like`,
      });
      expect(anonPublicLike.statusCode).toBe(200);
      const setCookie = extractCookieHeader(
        anonPublicLike.headers['set-cookie'],
        VISITOR_COOKIE_NAME,
      );
      expect(setCookie).not.toBeNull();
      expect(setCookie!).toMatch(/;\s*Secure/i);
      expect(setCookie!).toMatch(/HttpOnly/i);
      expect(setCookie!).toMatch(/SameSite=Lax/i);

      // Authenticated partner CAN like a private post
      const authPrivateLike = await app.inject({
        method: 'POST',
        url: `/api/posts/${privateId}/like`,
        headers: { cookie: thiagoCookie },
      });
      expect(authPrivateLike.statusCode).toBe(200);
      expect(authPrivateLike.json()).toEqual({ liked: true, likeCount: 1 });
    } finally {
      await app.close();
    }
  });

  it('filters GET /api/posts by visibility (private, public, all) and supports delete + non-UUID 404', async () => {
    const { app, thiagoCookie, nathalyCookie, uploadMedia } = await setupApp();
    try {
      const photo = await uploadMedia('post');
      const privRes = await app.inject({
        method: 'POST',
        url: '/api/posts',
        headers: { cookie: thiagoCookie },
        payload: { content: 'Só nós', isPublic: false, mediaIds: [photo.id] },
      });
      const privId = privRes.json().id as string;

      const pubRes = await app.inject({
        method: 'POST',
        url: '/api/posts',
        headers: { cookie: nathalyCookie },
        payload: { content: 'Para o mundo', isPublic: true },
      });
      const pubId = pubRes.json().id as string;

      const onlyPriv = await app.inject({
        method: 'GET',
        url: '/api/posts?visibility=private',
        headers: { cookie: thiagoCookie },
      });
      expect(onlyPriv.statusCode).toBe(200);
      expect(onlyPriv.json().posts.map((p: { id: string }) => p.id)).toEqual([privId]);

      const onlyPub = await app.inject({
        method: 'GET',
        url: '/api/posts?visibility=public',
        headers: { cookie: thiagoCookie },
      });
      expect(onlyPub.statusCode).toBe(200);
      expect(onlyPub.json().posts.map((p: { id: string }) => p.id)).toEqual([pubId]);

      const allRes = await app.inject({
        method: 'GET',
        url: '/api/posts?visibility=all',
        headers: { cookie: thiagoCookie },
      });
      expect(allRes.statusCode).toBe(200);
      expect(allRes.json().posts).toHaveLength(2);

      // Invalid visibility filter -> 400
      const badFilter = await app.inject({
        method: 'GET',
        url: '/api/posts?visibility=secret',
        headers: { cookie: thiagoCookie },
      });
      expect(badFilter.statusCode).toBe(400);

      // Non-UUID PATCH / DELETE -> 404
      expect(
        (
          await app.inject({
            method: 'PATCH',
            url: '/api/posts/not-a-uuid',
            headers: { cookie: thiagoCookie },
            payload: { isPublic: true },
          })
        ).statusCode,
      ).toBe(404);
      expect(
        (
          await app.inject({
            method: 'DELETE',
            url: '/api/posts/not-a-uuid',
            headers: { cookie: thiagoCookie },
          })
        ).statusCode,
      ).toBe(404);

      // Partner can delete the other partner's post
      const delRes = await app.inject({
        method: 'DELETE',
        url: `/api/posts/${pubId}`,
        headers: { cookie: thiagoCookie },
      });
      expect(delRes.statusCode).toBe(200);
      expect(
        (
          await app.inject({
            method: 'DELETE',
            url: `/api/posts/${pubId}`,
            headers: { cookie: thiagoCookie },
          })
        ).statusCode,
      ).toBe(404);
    } finally {
      await app.close();
    }
  });

  it('rate-limits POST /api/posts/:id/like per IP', async () => {
    const { app, thiagoCookie } = await setupApp({
      likeRateLimit: { max: 3, timeWindow: '1 minute' },
    });
    try {
      const pubRes = await app.inject({
        method: 'POST',
        url: '/api/posts',
        headers: { cookie: thiagoCookie },
        payload: { content: 'Rate test', isPublic: true },
      });
      const pubId = pubRes.json().id as string;

      for (let i = 0; i < 3; i += 1) {
        const res = await app.inject({
          method: 'POST',
          url: `/api/posts/${pubId}/like`,
          remoteAddress: '203.0.113.42',
        });
        expect(res.statusCode).toBe(200);
      }

      const blocked = await app.inject({
        method: 'POST',
        url: `/api/posts/${pubId}/like`,
        remoteAddress: '203.0.113.42',
      });
      expect(blocked.statusCode).toBe(429);

      const otherIp = await app.inject({
        method: 'POST',
        url: `/api/posts/${pubId}/like`,
        remoteAddress: '203.0.113.43',
      });
      expect(otherIp.statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });
});
