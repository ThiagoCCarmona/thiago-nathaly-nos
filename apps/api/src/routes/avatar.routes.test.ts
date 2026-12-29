import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PRESET_AVATAR_FRAMES } from '@nos/shared';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadEnv } from '../config/env.js';
import {
  createAuthService,
  SESSION_COOKIE_NAME,
} from '../services/auth.service.js';
import { createInMemoryAuthRepository } from '../services/auth.test-helpers.js';
import { createAvatarService } from '../services/avatar.service.js';
import { createInMemoryAvatarRepository } from '../services/avatar.test-helpers.js';
import { createMediaService } from '../services/media.service.js';
import { createInMemoryMediaRepository } from '../services/media.test-helpers.js';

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
        `Content-Disposition: form-data; name="file"; filename="image.png"\r\n` +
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

async function setupApp() {
  const uploadDir = createTempDir('nos-avatar-uploads-');
  const env = loadEnv({ NODE_ENV: 'test', UPLOAD_DIR: uploadDir });

  const authRepo = createInMemoryAuthRepository();
  const authService = createAuthService(authRepo);
  await authService.seedCoupleUsers({
    thiago: 'thiago-strong-password',
    nathaly: 'nathaly-strong-password',
  });

  const mediaRepo = createInMemoryMediaRepository();
  const mediaService = createMediaService(mediaRepo, { uploadDir });

  const avatarRepo = createInMemoryAvatarRepository({
    getUsers: () => authRepo.getUsers(),
  });
  const avatarService = createAvatarService(avatarRepo, mediaRepo);
  await avatarService.seedPresetFrames();

  const app = buildApp({
    env,
    authService,
    mediaService,
    avatarService,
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
    const png = await sharp({
      create: {
        width: 64,
        height: 64,
        channels: 4,
        background: { r: 255, g: 77, b: 148, alpha: 0.8 },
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
      headers: { 'content-type': contentType, cookie },
      payload,
    });
    expect(res.statusCode).toBe(201);
    return res.json() as { id: string; url: string };
  };

  return {
    app,
    avatarService,
    thiagoCookie,
    nathalyCookie,
    uploadMedia,
  };
}

describe('Avatar Profiles & Custom Frame Studio routes', () => {
  it('requires authentication on all /api/avatars/* routes (401)', async () => {
    const { app } = await setupApp();
    try {
      const fakeId = randomUUID();
      expect(
        (await app.inject({ method: 'GET', url: '/api/avatars/profiles' }))
          .statusCode,
      ).toBe(401);
      expect(
        (
          await app.inject({
            method: 'PATCH',
            url: '/api/avatars/profiles/thiago',
            payload: { avatarMediaId: null },
          })
        ).statusCode,
      ).toBe(401);
      expect(
        (await app.inject({ method: 'GET', url: '/api/avatars/frames' }))
          .statusCode,
      ).toBe(401);
      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/api/avatars/frames',
            payload: {
              name: 'Hack',
              config: {
                borderStyle: 'solid',
                primaryColor: '#FF4D94',
                thickness: 3,
              },
            },
          })
        ).statusCode,
      ).toBe(401);
      expect(
        (
          await app.inject({
            method: 'DELETE',
            url: `/api/avatars/frames/${fakeId}`,
          })
        ).statusCode,
      ).toBe(401);
    } finally {
      await app.close();
    }
  });

  it('seeds all 6 Neon Suave presets idempotently and returns both partners', async () => {
    const { app, avatarService, thiagoCookie } = await setupApp();
    try {
      // Calling seedPresetFrames again must not duplicate presets.
      await avatarService.seedPresetFrames();

      const framesRes = await app.inject({
        method: 'GET',
        url: '/api/avatars/frames',
        headers: { cookie: thiagoCookie },
      });
      expect(framesRes.statusCode).toBe(200);
      const { frames } = framesRes.json() as {
        frames: Array<{
          id: string;
          name: string;
          isPreset: boolean;
          overlayMediaId: string | null;
          overlayUrl: string | null;
        }>;
      };
      expect(frames).toHaveLength(PRESET_AVATAR_FRAMES.length);
      expect(frames.map((f) => f.id)).toEqual(
        PRESET_AVATAR_FRAMES.map((p) => p.id),
      );
      expect(frames.every((f) => f.isPreset)).toBe(true);
      expect(
        frames.every((f) => f.overlayMediaId === null && f.overlayUrl === null),
      ).toBe(true);

      const profilesRes = await app.inject({
        method: 'GET',
        url: '/api/avatars/profiles',
        headers: { cookie: thiagoCookie },
      });
      expect(profilesRes.statusCode).toBe(200);
      expect(profilesRes.json()).toEqual({
        profiles: [
          {
            username: 'thiago',
            displayName: 'Thiago',
            avatarMediaId: null,
            avatarUrl: null,
            activeFrame: null,
          },
          {
            username: 'nathaly',
            displayName: 'Nathaly',
            avatarMediaId: null,
            avatarUrl: null,
            activeFrame: null,
          },
        ],
      });
    } finally {
      await app.close();
    }
  });

  it('lets either partner update the other partner avatar & frame and enforces media/frame validation', async () => {
    const { app, thiagoCookie, nathalyCookie, uploadMedia } = await setupApp();
    try {
      const nathalyAvatar = await uploadMedia('private_avatar', thiagoCookie);
      const thiagoAvatar = await uploadMedia('private_avatar', nathalyCookie);
      const postMedia = await uploadMedia('post', thiagoCookie);
      const frameMedia = await uploadMedia('private_frame', thiagoCookie);
      const preset = PRESET_AVATAR_FRAMES[0]!;

      // Reject unknown username with 404.
      expect(
        (
          await app.inject({
            method: 'PATCH',
            url: '/api/avatars/profiles/visitor',
            headers: { cookie: thiagoCookie },
            payload: { avatarMediaId: null },
          })
        ).statusCode,
      ).toBe(404);

      // Reject post-scoped and private_frame-scoped media as avatar (400).
      expect(
        (
          await app.inject({
            method: 'PATCH',
            url: '/api/avatars/profiles/nathaly',
            headers: { cookie: thiagoCookie },
            payload: { avatarMediaId: postMedia.id },
          })
        ).statusCode,
      ).toBe(400);
      expect(
        (
          await app.inject({
            method: 'PATCH',
            url: '/api/avatars/profiles/nathaly',
            headers: { cookie: thiagoCookie },
            payload: { avatarMediaId: frameMedia.id },
          })
        ).statusCode,
      ).toBe(400);

      // Reject missing/invalid avatarMediaId and activeFrameId (400).
      expect(
        (
          await app.inject({
            method: 'PATCH',
            url: '/api/avatars/profiles/nathaly',
            headers: { cookie: thiagoCookie },
            payload: { avatarMediaId: randomUUID() },
          })
        ).statusCode,
      ).toBe(400);
      expect(
        (
          await app.inject({
            method: 'PATCH',
            url: '/api/avatars/profiles/nathaly',
            headers: { cookie: thiagoCookie },
            payload: { avatarMediaId: 'not-a-uuid' },
          })
        ).statusCode,
      ).toBe(400);
      expect(
        (
          await app.inject({
            method: 'PATCH',
            url: '/api/avatars/profiles/nathaly',
            headers: { cookie: thiagoCookie },
            payload: { activeFrameId: randomUUID() },
          })
        ).statusCode,
      ).toBe(400);
      expect(
        (
          await app.inject({
            method: 'PATCH',
            url: '/api/avatars/profiles/nathaly',
            headers: { cookie: thiagoCookie },
            payload: { activeFrameId: 'not-a-uuid' },
          })
        ).statusCode,
      ).toBe(400);

      // Missing activeFrameId rejects atomically without mutating avatarMediaId.
      expect(
        (
          await app.inject({
            method: 'PATCH',
            url: '/api/avatars/profiles/nathaly',
            headers: { cookie: thiagoCookie },
            payload: {
              avatarMediaId: nathalyAvatar.id,
              activeFrameId: randomUUID(),
            },
          })
        ).statusCode,
      ).toBe(400);
      const afterFailedPatch = await app.inject({
        method: 'GET',
        url: '/api/avatars/profiles',
        headers: { cookie: thiagoCookie },
      });
      expect(
        (
          afterFailedPatch.json() as {
            profiles: Array<{ username: string; avatarMediaId: string | null }>;
          }
        ).profiles.find((p) => p.username === 'nathaly')?.avatarMediaId,
      ).toBeNull();

      // Thiago updates Nathaly's avatar + frame.
      const patchNathalyRes = await app.inject({
        method: 'PATCH',
        url: '/api/avatars/profiles/nathaly',
        headers: { cookie: thiagoCookie },
        payload: {
          avatarMediaId: nathalyAvatar.id,
          activeFrameId: preset.id,
        },
      });
      expect(patchNathalyRes.statusCode).toBe(200);
      expect(patchNathalyRes.json()).toMatchObject({
        username: 'nathaly',
        displayName: 'Nathaly',
        avatarMediaId: nathalyAvatar.id,
        avatarUrl: nathalyAvatar.url,
        activeFrame: {
          id: preset.id,
          name: preset.name,
          isPreset: true,
        },
      });

      // Nathaly updates Thiago's avatar + frame symmetrically.
      const patchThiagoRes = await app.inject({
        method: 'PATCH',
        url: '/api/avatars/profiles/thiago',
        headers: { cookie: nathalyCookie },
        payload: {
          avatarMediaId: thiagoAvatar.id,
          activeFrameId: PRESET_AVATAR_FRAMES[2]!.id,
        },
      });
      expect(patchThiagoRes.statusCode).toBe(200);

      // GET /api/avatars/profiles reflects both updates.
      const listRes = await app.inject({
        method: 'GET',
        url: '/api/avatars/profiles',
        headers: { cookie: nathalyCookie },
      });
      expect(listRes.statusCode).toBe(200);
      const { profiles } = listRes.json() as {
        profiles: Array<{
          username: string;
          avatarMediaId: string | null;
          avatarUrl: string | null;
          activeFrame: { id: string } | null;
        }>;
      };
      expect(profiles[0]).toMatchObject({
        username: 'thiago',
        avatarMediaId: thiagoAvatar.id,
        avatarUrl: thiagoAvatar.url,
        activeFrame: { id: PRESET_AVATAR_FRAMES[2]!.id },
      });
      expect(profiles[1]).toMatchObject({
        username: 'nathaly',
        avatarMediaId: nathalyAvatar.id,
        avatarUrl: nathalyAvatar.url,
        activeFrame: { id: preset.id },
      });

      // Private avatar media stays inaccessible to anonymous visitors (401).
      expect(
        (await app.inject({ method: 'GET', url: nathalyAvatar.url }))
          .statusCode,
      ).toBe(401);

      // Clearing avatarMediaId resets to null without touching activeFrame.
      const clearRes = await app.inject({
        method: 'PATCH',
        url: '/api/avatars/profiles/nathaly',
        headers: { cookie: nathalyCookie },
        payload: { avatarMediaId: null },
      });
      expect(clearRes.statusCode).toBe(200);
      expect(clearRes.json()).toMatchObject({
        username: 'nathaly',
        avatarMediaId: null,
        avatarUrl: null,
        activeFrame: { id: preset.id },
      });
    } finally {
      await app.close();
    }
  });

  it('creates CSS/SVG and PNG overlay custom frames, protects presets, and unsets worn custom frame on delete', async () => {
    const { app, thiagoCookie, nathalyCookie, uploadMedia } = await setupApp();
    try {
      const overlayMedia = await uploadMedia('private_frame', nathalyCookie);
      const avatarMedia = await uploadMedia('private_avatar', thiagoCookie);

      // Reject wrong-scope / invalid overlayMediaId (400).
      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/api/avatars/frames',
            headers: { cookie: thiagoCookie },
            payload: {
              name: 'Errada',
              config: {
                borderStyle: 'solid',
                primaryColor: '#FF4D94',
                thickness: 3,
              },
              overlayMediaId: avatarMedia.id,
            },
          })
        ).statusCode,
      ).toBe(400);
      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/api/avatars/frames',
            headers: { cookie: thiagoCookie },
            payload: {
              name: 'Missing',
              config: {
                borderStyle: 'solid',
                primaryColor: '#FF4D94',
                thickness: 3,
              },
              overlayMediaId: randomUUID(),
            },
          })
        ).statusCode,
      ).toBe(400);

      // 1) Custom CSS/SVG frame (gradient + badge "T+N").
      const cssFrameRes = await app.inject({
        method: 'POST',
        url: '/api/avatars/frames',
        headers: { cookie: thiagoCookie },
        payload: {
          name: 'Gradiente T+N',
          config: {
            borderStyle: 'gradient',
            primaryColor: '#FF4D94',
            secondaryColor: '#38BDF8',
            thickness: 4,
            badgeText: 'T+N',
            badgeBgColor: '#050507',
            badgeTextColor: '#FAFAFC',
            glowIntensity: 10,
          },
        },
      });
      expect(cssFrameRes.statusCode).toBe(201);
      const cssFrame = cssFrameRes.json() as {
        id: string;
        isPreset: boolean;
        overlayMediaId: string | null;
        overlayUrl: string | null;
      };
      expect(cssFrame).toMatchObject({
        name: 'Gradiente T+N',
        isPreset: false,
        overlayMediaId: null,
        overlayUrl: null,
      });

      // 2) Custom PNG overlay frame.
      const pngFrameRes = await app.inject({
        method: 'POST',
        url: '/api/avatars/frames',
        headers: { cookie: nathalyCookie },
        payload: {
          name: 'Moldura PNG',
          config: {
            borderStyle: 'solid',
            primaryColor: '#34D399',
            thickness: 2,
          },
          overlayMediaId: overlayMedia.id,
        },
      });
      expect(pngFrameRes.statusCode).toBe(201);
      const pngFrame = pngFrameRes.json() as {
        id: string;
        isPreset: boolean;
        overlayMediaId: string | null;
        overlayUrl: string | null;
      };
      expect(pngFrame).toMatchObject({
        name: 'Moldura PNG',
        isPreset: false,
        overlayMediaId: overlayMedia.id,
        overlayUrl: overlayMedia.url,
      });

      // Frame overlay PNG stays inaccessible to anonymous visitors (401).
      expect(
        (await app.inject({ method: 'GET', url: overlayMedia.url })).statusCode,
      ).toBe(401);

      // Cannot delete built-in preset (400).
      const deletePresetRes = await app.inject({
        method: 'DELETE',
        url: `/api/avatars/frames/${PRESET_AVATAR_FRAMES[0]!.id}`,
        headers: { cookie: thiagoCookie },
      });
      expect(deletePresetRes.statusCode).toBe(400);

      // Missing and non-UUID frame IDs return 404.
      expect(
        (
          await app.inject({
            method: 'DELETE',
            url: '/api/avatars/frames/not-a-uuid',
            headers: { cookie: thiagoCookie },
          })
        ).statusCode,
      ).toBe(404);
      expect(
        (
          await app.inject({
            method: 'DELETE',
            url: `/api/avatars/frames/${randomUUID()}`,
            headers: { cookie: thiagoCookie },
          })
        ).statusCode,
      ).toBe(404);

      // Equip custom CSS frame on Nathaly, then delete it while worn.
      const equipRes = await app.inject({
        method: 'PATCH',
        url: '/api/avatars/profiles/nathaly',
        headers: { cookie: thiagoCookie },
        payload: { activeFrameId: cssFrame.id },
      });
      expect(equipRes.statusCode).toBe(200);
      expect(equipRes.json().activeFrame?.id).toBe(cssFrame.id);

      const deleteCustomRes = await app.inject({
        method: 'DELETE',
        url: `/api/avatars/frames/${cssFrame.id}`,
        headers: { cookie: nathalyCookie },
      });
      expect(deleteCustomRes.statusCode).toBe(200);
      expect(deleteCustomRes.json()).toEqual({ ok: true });

      // Frame list now has 6 presets + 1 remaining custom PNG frame.
      const framesAfterRes = await app.inject({
        method: 'GET',
        url: '/api/avatars/frames',
        headers: { cookie: thiagoCookie },
      });
      const remainingIds = (
        framesAfterRes.json() as { frames: Array<{ id: string }> }
      ).frames.map((f) => f.id);
      expect(remainingIds).not.toContain(cssFrame.id);
      expect(remainingIds).toContain(pngFrame.id);
      expect(remainingIds).toHaveLength(PRESET_AVATAR_FRAMES.length + 1);

      // Nathaly's activeFrame is reset cleanly to null.
      const profilesAfterRes = await app.inject({
        method: 'GET',
        url: '/api/avatars/profiles',
        headers: { cookie: thiagoCookie },
      });
      expect(profilesAfterRes.statusCode).toBe(200);
      const profilesAfter = (
        profilesAfterRes.json() as {
          profiles: Array<{
            username: string;
            activeFrame: { id: string } | null;
          }>;
        }
      ).profiles;
      expect(profilesAfter.find((p) => p.username === 'nathaly')?.activeFrame).toBeNull();

      // Update remaining custom PNG frame overlayScale and name via PATCH.
      const patchRes = await app.inject({
        method: 'PATCH',
        url: `/api/avatars/frames/${pngFrame.id}`,
        headers: { cookie: thiagoCookie },
        payload: {
          name: 'Coroa Ajustada',
          config: {
            borderStyle: 'solid',
            primaryColor: '#FF4D94',
            thickness: 3,
            overlayScale: 1.55,
          },
        },
      });
      expect(patchRes.statusCode).toBe(200);
      expect(patchRes.json()).toMatchObject({
        id: pngFrame.id,
        name: 'Coroa Ajustada',
        config: { overlayScale: 1.55 },
      });

      // Reject editing preset frame with 400 and unknown frame with 404.
      expect(
        (
          await app.inject({
            method: 'PATCH',
            url: `/api/avatars/frames/${PRESET_AVATAR_FRAMES[0]!.id}`,
            headers: { cookie: thiagoCookie },
            payload: { name: 'Hack Preset' },
          })
        ).statusCode,
      ).toBe(400);
      expect(
        (
          await app.inject({
            method: 'PATCH',
            url: `/api/avatars/frames/${randomUUID()}`,
            headers: { cookie: thiagoCookie },
            payload: { name: 'Ghost' },
          })
        ).statusCode,
      ).toBe(404);
    } finally {
      await app.close();
    }
  });
});
