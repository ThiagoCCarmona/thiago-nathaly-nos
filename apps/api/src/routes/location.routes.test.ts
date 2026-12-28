import { randomUUID } from 'node:crypto';
import {
  MAX_SAVED_PLACES,
  type LocationOverviewDto,
  type SavedPlaceDto,
} from '@nos/shared';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadEnv } from '../config/env.js';
import {
  createAuthService,
  SESSION_COOKIE_NAME,
} from '../services/auth.service.js';
import { createInMemoryAuthRepository } from '../services/auth.test-helpers.js';
import { createLocationService } from '../services/location.service.js';
import { createInMemoryLocationRepository } from '../services/location.test-helpers.js';
import { createPushService } from '../services/push.service.js';
import { createInMemoryPushRepository } from '../services/push.test-helpers.js';
import { createRealtimeHub } from '../services/realtime.hub.js';

function extractCookie(
  setCookieHeader: string | string[] | undefined,
  cookieName: string,
): string {
  const cookies = !setCookieHeader
    ? []
    : Array.isArray(setCookieHeader)
      ? setCookieHeader
      : [setCookieHeader];
  const match = cookies.find((c) => c.startsWith(`${cookieName}=`));
  if (!match) {
    throw new Error(`Missing cookie ${cookieName}`);
  }
  return match.split(';')[0] ?? match;
}

function basicAuth(username: string, password: string): string {
  return `Basic ${Buffer.from(`${username}:${password}`, 'utf8').toString('base64')}`;
}

async function setupRouteApp(overrides: {
  thiagoToken?: string;
  nathalyToken?: string;
  owntracksRateLimit?: { max: number; timeWindow: string | number };
} = {}) {
  const env = loadEnv({
    NODE_ENV: 'test',
    OWNTRACKS_TOKEN_THIAGO: overrides.thiagoToken ?? 'tok-thiago-route-1',
    OWNTRACKS_TOKEN_NATHALY: overrides.nathalyToken ?? 'tok-nathaly-route-2',
  });

  const authRepo = createInMemoryAuthRepository();
  const authService = createAuthService(authRepo);
  await authService.seedCoupleUsers({
    thiago: 'thiago-strong-password',
    nathaly: 'nathaly-strong-password',
  });

  const realtimeHub = createRealtimeHub();
  const pushRepo = createInMemoryPushRepository({
    getUsers: () => authRepo.getUsers(),
  });
  const pushService = createPushService(pushRepo, { env, realtimeHub });
  const locationRepo = createInMemoryLocationRepository({
    getUsers: () => authRepo.getUsers(),
  });
  const locationService = createLocationService(locationRepo, {
    env,
    realtimeHub,
    pushService,
  });

  const app = buildApp({
    env,
    authService,
    realtimeHub,
    pushService,
    locationService,
    owntracksRateLimit: overrides.owntracksRateLimit,
    checkDb: async () => true,
    logger: false,
  });
  await app.ready();

  const login = async (username: 'thiago' | 'nathaly', password: string) => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username, password },
    });
    return extractCookie(res.headers['set-cookie'], SESSION_COOKIE_NAME);
  };

  return {
    app,
    env,
    locationRepo,
    thiagoCookie: await login('thiago', 'thiago-strong-password'),
    nathalyCookie: await login('nathaly', 'nathaly-strong-password'),
  };
}

describe('Location & OwnTracks routes', () => {
  it('enforces Bearer and Basic Auth (binding username when thiago/nathaly) on POST /api/location/owntracks', async () => {
    const { app } = await setupRouteApp({
      thiagoToken: 'thiago-tok',
      nathalyToken: 'nathaly-tok',
    });
    try {
      // Missing auth -> 401
      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/api/location/owntracks',
            payload: { _type: 'location', lat: -23.55, lon: -46.63, acc: 10 },
          })
        ).statusCode,
      ).toBe(401);

      // Invalid Bearer -> 401
      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/api/location/owntracks',
            headers: { authorization: 'Bearer wrong-token' },
            payload: { _type: 'location', lat: -23.55, lon: -46.63, acc: 10 },
          })
        ).statusCode,
      ).toBe(401);

      // Basic Auth mismatch: username 'nathaly' with Thiago's token -> 401!
      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/api/location/owntracks',
            headers: { authorization: basicAuth('nathaly', 'thiago-tok') },
            payload: { _type: 'location', lat: -23.55, lon: -46.63, acc: 10 },
          })
        ).statusCode,
      ).toBe(401);

      // Basic Auth malformed (no colon) -> 401
      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/api/location/owntracks',
            headers: {
              authorization: `Basic ${Buffer.from('no-colon').toString('base64')}`,
            },
            payload: { _type: 'lwt' },
          })
        ).statusCode,
      ).toBe(401);

      // Valid Bearer token -> 200 []
      const bearerRes = await app.inject({
        method: 'POST',
        url: '/api/location/owntracks',
        headers: { authorization: 'Bearer thiago-tok' },
        payload: { _type: 'location', lat: -23.55, lon: -46.63, acc: 15 },
      });
      expect(bearerRes.statusCode).toBe(200);
      expect(bearerRes.json()).toEqual([]);

      // Valid Basic Auth (nathaly:<token>) -> 200 []
      const basicRes = await app.inject({
        method: 'POST',
        url: '/api/location/owntracks',
        headers: { authorization: basicAuth('nathaly', 'nathaly-tok') },
        payload: { _type: 'location', lat: -23.5505, lon: -46.6333, acc: 12 },
      });
      expect(basicRes.statusCode).toBe(200);
      expect(basicRes.json()).toEqual([]);
    } finally {
      await app.close();
    }
  });

  it('requires session auth for /api/location/* management endpoints and serves .otrc config with attachment header', async () => {
    const { app, thiagoCookie, nathalyCookie } = await setupRouteApp({
      thiagoToken: 'thiago-otrc-secret',
      nathalyToken: 'nathaly-otrc-secret',
    });
    try {
      const fakeId = randomUUID();
      expect(
        (await app.inject({ method: 'GET', url: '/api/location/overview' }))
          .statusCode,
      ).toBe(401);
      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/api/location/places',
            payload: { name: 'Casa', lat: -23.55, lng: -46.63 },
          })
        ).statusCode,
      ).toBe(401);
      expect(
        (
          await app.inject({
            method: 'PATCH',
            url: `/api/location/places/${fakeId}`,
            payload: { name: 'Nova' },
          })
        ).statusCode,
      ).toBe(401);
      expect(
        (
          await app.inject({
            method: 'DELETE',
            url: `/api/location/places/${fakeId}`,
          })
        ).statusCode,
      ).toBe(401);
      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/api/location/request-refresh',
          })
        ).statusCode,
      ).toBe(401);
      expect(
        (
          await app.inject({
            method: 'PATCH',
            url: '/api/location/sharing',
            payload: { sharingPaused: true },
          })
        ).statusCode,
      ).toBe(401);
      expect(
        (
          await app.inject({
            method: 'GET',
            url: '/api/location/owntracks-config',
          })
        ).statusCode,
      ).toBe(401);

      const otrcRes = await app.inject({
        method: 'GET',
        url: '/api/location/owntracks-config',
        headers: { cookie: nathalyCookie },
      });
      expect(otrcRes.statusCode).toBe(200);
      expect(otrcRes.headers['content-type']).toContain('application/json');
      expect(otrcRes.headers['content-disposition']).toBe(
        'attachment; filename="nos-nathaly.otrc"',
      );
      expect(otrcRes.headers['cache-control']).toBe('no-store');
      expect(otrcRes.json()).toEqual({
        _type: 'configuration',
        mode: 3,
        monitoring: 1,
        cmd: true,
        auth: true,
        url: 'https://nos.tccodes.com.br/api/location/owntracks',
        username: 'nathaly',
        password: 'nathaly-otrc-secret',
      });

      const thiagoOtrc = await app.inject({
        method: 'GET',
        url: '/api/location/owntracks-config',
        headers: { cookie: thiagoCookie },
      });
      expect(thiagoOtrc.statusCode).toBe(200);
      expect(thiagoOtrc.headers['content-disposition']).toBe(
        'attachment; filename="nos-thiago.otrc"',
      );
      expect(thiagoOtrc.json().password).toBe('thiago-otrc-secret');
    } finally {
      await app.close();
    }
  });

  it('supports full saved places CRUD, 20-place limit (400), setWaypoints drain, refresh, and sharingPaused via HTTP', async () => {
    const { app, thiagoCookie, nathalyCookie } = await setupRouteApp({
      thiagoToken: 'thiago-tok',
      nathalyToken: 'nathaly-tok',
    });
    try {
      let firstPlace: SavedPlaceDto | null = null;
      for (let i = 0; i < MAX_SAVED_PLACES; i += 1) {
        const res = await app.inject({
          method: 'POST',
          url: '/api/location/places',
          headers: { cookie: thiagoCookie },
          payload: {
            name: `Local ${i + 1}`,
            lat: -23.55 + i * 0.01,
            lng: -46.63,
            radiusMeters: 150,
            color: 'pink',
          },
        });
        expect(res.statusCode).toBe(201);
        if (i === 0) {
          firstPlace = res.json() as SavedPlaceDto;
        }
      }

      // 21st place returns 400.
      const overflowRes = await app.inject({
        method: 'POST',
        url: '/api/location/places',
        headers: { cookie: thiagoCookie },
        payload: {
          name: 'Local 21',
          lat: -23.9,
          lng: -46.9,
        },
      });
      expect(overflowRes.statusCode).toBe(400);

      // Next OwnTracks check-in returns setWaypoints with 20 waypoints.
      const syncRes = await app.inject({
        method: 'POST',
        url: '/api/location/owntracks',
        headers: { authorization: basicAuth('nathaly', 'nathaly-tok') },
        payload: { _type: 'status' },
      });
      expect(syncRes.statusCode).toBe(200);
      const syncBody = syncRes.json() as Array<Record<string, unknown>>;
      expect(syncBody).toHaveLength(1);
      expect(syncBody[0]).toMatchObject({ _type: 'cmd', action: 'setWaypoints' });

      // Subsequent check-in returns [].
      const secondSync = await app.inject({
        method: 'POST',
        url: '/api/location/owntracks',
        headers: { authorization: basicAuth('nathaly', 'nathaly-tok') },
        payload: { _type: 'status' },
      });
      expect(secondSync.statusCode).toBe(200);
      expect(secondSync.json()).toEqual([]);

      // Update + delete + request refresh.
      const patchRes = await app.inject({
        method: 'PATCH',
        url: `/api/location/places/${firstPlace!.id}`,
        headers: { cookie: nathalyCookie },
        payload: { name: 'Casa Atualizada' },
      });
      expect(patchRes.statusCode).toBe(200);
      expect((patchRes.json() as SavedPlaceDto).name).toBe('Casa Atualizada');

      const refreshRes = await app.inject({
        method: 'POST',
        url: '/api/location/request-refresh',
        headers: { cookie: thiagoCookie },
      });
      expect(refreshRes.statusCode).toBe(200);

      const nathalyCheckin = await app.inject({
        method: 'POST',
        url: '/api/location/owntracks',
        headers: { authorization: basicAuth('nathaly', 'nathaly-tok') },
        payload: { _type: 'location', lat: -23.55, lon: -46.63, acc: 10 },
      });
      expect(nathalyCheckin.statusCode).toBe(200);
      const cmds = nathalyCheckin.json() as Array<{ action: string }>;
      expect(cmds.map((c) => c.action)).toEqual([
        'setWaypoints',
        'reportLocation',
      ]);

      // Pause sharing and verify overview redacts Nathaly's coordinates.
      const pauseRes = await app.inject({
        method: 'PATCH',
        url: '/api/location/sharing',
        headers: { cookie: nathalyCookie },
        payload: { sharingPaused: true },
      });
      expect(pauseRes.statusCode).toBe(200);
      expect(pauseRes.json()).toEqual({ sharingPaused: true });

      const overviewRes = await app.inject({
        method: 'GET',
        url: '/api/location/overview',
        headers: { cookie: thiagoCookie },
      });
      expect(overviewRes.statusCode).toBe(200);
      const overview = overviewRes.json() as LocationOverviewDto;
      expect(overview.savedPlaces).toHaveLength(MAX_SAVED_PLACES);
      expect(
        overview.partners.find((p) => p.username === 'nathaly'),
      ).toMatchObject({
        sharingPaused: true,
        lat: null,
        lng: null,
        accuracy: null,
        battery: null,
        insidePlaceIds: [],
        insidePlaceNames: [],
      });

      const deleteRes = await app.inject({
        method: 'DELETE',
        url: `/api/location/places/${firstPlace!.id}`,
        headers: { cookie: thiagoCookie },
      });
      expect(deleteRes.statusCode).toBe(200);
      expect(deleteRes.json()).toEqual({ ok: true });
      expect(
        (
          await app.inject({
            method: 'DELETE',
            url: '/api/location/places/not-a-uuid',
            headers: { cookie: thiagoCookie },
          })
        ).statusCode,
      ).toBe(404);
    } finally {
      await app.close();
    }
  });

  it('encapsulates rate limiting on POST /api/location/owntracks per IP', async () => {
    const { app } = await setupRouteApp({
      thiagoToken: 'thiago-tok',
      owntracksRateLimit: { max: 2, timeWindow: '1 minute' },
    });
    try {
      const r1 = await app.inject({
        method: 'POST',
        url: '/api/location/owntracks',
        headers: { authorization: 'Bearer thiago-tok' },
        remoteAddress: '198.51.100.20',
        payload: { _type: 'lwt' },
      });
      const r2 = await app.inject({
        method: 'POST',
        url: '/api/location/owntracks',
        headers: { authorization: 'Bearer thiago-tok' },
        remoteAddress: '198.51.100.20',
        payload: { _type: 'lwt' },
      });
      const r3 = await app.inject({
        method: 'POST',
        url: '/api/location/owntracks',
        headers: { authorization: 'Bearer thiago-tok' },
        remoteAddress: '198.51.100.20',
        payload: { _type: 'lwt' },
      });
      const otherIp = await app.inject({
        method: 'POST',
        url: '/api/location/owntracks',
        headers: { authorization: 'Bearer thiago-tok' },
        remoteAddress: '198.51.100.21',
        payload: { _type: 'lwt' },
      });

      expect(r1.statusCode).toBe(200);
      expect(r2.statusCode).toBe(200);
      expect(r3.statusCode).toBe(429);
      expect(otherIp.statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });
});
