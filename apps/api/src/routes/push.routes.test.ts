import { randomUUID } from 'node:crypto';
import {
  DEFAULT_QUICK_NOTIFICATIONS,
  type NotificationLogDto,
  type QuickNotificationDto,
  type WsServerEvent,
} from '@nos/shared';
import { describe, expect, it, vi } from 'vitest';
import webpush, { type RequestOptions } from 'web-push';
import WebSocket from 'ws';
import { buildApp } from '../app.js';
import { loadEnv } from '../config/env.js';
import {
  createAuthService,
  SESSION_COOKIE_NAME,
} from '../services/auth.service.js';
import { createInMemoryAuthRepository } from '../services/auth.test-helpers.js';
import {
  createPushService,
  type WebPushSendFn,
} from '../services/push.service.js';
import { createInMemoryPushRepository } from '../services/push.test-helpers.js';
import { createRealtimeHub } from '../services/realtime.hub.js';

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

function waitForJsonEvent(ws: WebSocket, timeoutMs = 2000): Promise<WsServerEvent> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('Timed out waiting for WebSocket message'));
    }, timeoutMs);

    ws.once('message', (raw) => {
      clearTimeout(timer);
      const text = Buffer.isBuffer(raw)
        ? raw.toString('utf8')
        : Array.isArray(raw)
          ? Buffer.concat(raw).toString('utf8')
          : Buffer.from(raw).toString('utf8');
      resolve(JSON.parse(text) as WsServerEvent);
    });
  });
}

async function setupApp(overrides: {
  env?: NodeJS.ProcessEnv;
  sendWebPush?: WebPushSendFn | null;
  pushRateLimit?: { max: number; timeWindow: string | number };
} = {}) {
  const env = loadEnv({
    NODE_ENV: 'test',
    APP_URL: 'https://nos.example',
    ...overrides.env,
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
  const sendWebPushMock = vi.fn<WebPushSendFn>(async () => ({ statusCode: 201 }));
  const pushService = createPushService(pushRepo, {
    env,
    realtimeHub,
    sendWebPush:
      overrides.sendWebPush === null
        ? undefined
        : (overrides.sendWebPush ?? sendWebPushMock),
  });
  await pushService.seedDefaultPresets();

  const app = buildApp({
    env,
    authService,
    realtimeHub,
    pushService,
    pushRateLimit: overrides.pushRateLimit,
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
  const users = authRepo.getUsers();
  const thiagoUser = users.find((user) => user.username === 'thiago')!;
  const nathalyUser = users.find((user) => user.username === 'nathaly')!;

  return {
    app,
    env,
    realtimeHub,
    pushRepo,
    pushService,
    sendWebPushMock,
    thiagoCookie,
    nathalyCookie,
    thiagoUser,
    nathalyUser,
  };
}

describe('WebSocket Hub & Push Notification routes', () => {
  it('rejects unauthenticated /api/push/*, /api/notifications/*, and /api/ws requests with 401', async () => {
    const { app } = await setupApp();
    try {
      const fakeId = randomUUID();
      expect(
        (await app.inject({ method: 'GET', url: '/api/push/vapid-public-key' }))
          .statusCode,
      ).toBe(401);
      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/api/push/subscribe',
            payload: {
              endpoint: 'https://push.example/device-1',
              keys: { p256dh: 'key-1', auth: 'auth-1' },
            },
          })
        ).statusCode,
      ).toBe(401);
      expect(
        (
          await app.inject({
            method: 'DELETE',
            url: '/api/push/subscribe',
            payload: { endpoint: 'https://push.example/device-1' },
          })
        ).statusCode,
      ).toBe(401);
      expect(
        (await app.inject({ method: 'GET', url: '/api/notifications/presets' }))
          .statusCode,
      ).toBe(401);
      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/api/notifications/presets',
            payload: { title: 'Oi', body: 'Tudo bem?', icon: 'heart' },
          })
        ).statusCode,
      ).toBe(401);
      expect(
        (
          await app.inject({
            method: 'PATCH',
            url: `/api/notifications/presets/${fakeId}`,
            payload: { title: 'Novo' },
          })
        ).statusCode,
      ).toBe(401);
      expect(
        (
          await app.inject({
            method: 'DELETE',
            url: `/api/notifications/presets/${fakeId}`,
          })
        ).statusCode,
      ).toBe(401);
      expect(
        (
          await app.inject({
            method: 'POST',
            url: `/api/notifications/presets/${fakeId}/send`,
          })
        ).statusCode,
      ).toBe(401);
      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/api/notifications/custom',
            payload: { title: 'Oi', body: 'Teste' },
          })
        ).statusCode,
      ).toBe(401);
      expect(
        (await app.inject({ method: 'GET', url: '/api/notifications/history' }))
          .statusCode,
      ).toBe(401);

      // Non-upgrade HTTP request to /api/ws returns 401.
      expect(
        (await app.inject({ method: 'GET', url: '/api/ws' })).statusCode,
      ).toBe(401);

      // Real WS upgrade without cookie or with invalid cookie is rejected with 401 before upgrade.
      await expect(app.injectWS('/api/ws')).rejects.toThrow(/401/);
      await expect(
        app.injectWS('/api/ws', {
          headers: { cookie: `${SESSION_COOKIE_NAME}=invalid-token` },
        }),
      ).rejects.toThrow(/401/);
    } finally {
      await app.close();
    }
  });

  it('enforces Origin validation in production (403 on CSWSH mismatch) and handles ping, chat_focus, malformed frames, and typing relay', async () => {
    const {
      app,
      realtimeHub,
      thiagoCookie,
      nathalyCookie,
      thiagoUser,
    } = await setupApp({
      env: {
        NODE_ENV: 'production',
        APP_URL: 'https://nos.example',
        DATABASE_URL: 'postgresql://nos:nos@db:5432/nos',
        SESSION_SECRET: 's'.repeat(32),
        ENCRYPTION_KEY: 'e'.repeat(32),
      },
    });
    try {
      await expect(
        app.injectWS('/api/ws', {
          headers: {
            cookie: thiagoCookie,
            origin: 'https://evil.example',
          },
        }),
      ).rejects.toThrow(/403/);

      await expect(
        app.injectWS('/api/ws', {
          headers: {
            cookie: thiagoCookie,
            origin: 'not-a-valid-url',
          },
        }),
      ).rejects.toThrow(/403/);

      const thiagoWs = await app.injectWS('/api/ws', {
        headers: {
          cookie: thiagoCookie,
          origin: 'https://nos.example',
        },
      });
      const nathalyWs = await app.injectWS('/api/ws', {
        headers: {
          cookie: nathalyCookie,
          origin: 'https://nos.example',
        },
      });

      try {
        // Malformed JSON and invalid schema must be ignored without closing the socket.
        thiagoWs.send('{not valid json');
        thiagoWs.send(JSON.stringify({ type: 'unknown_event' }));

        const pongPromise = waitForJsonEvent(thiagoWs);
        thiagoWs.send(JSON.stringify({ type: 'ping' }));
        expect(await pongPromise).toEqual({ type: 'pong' });

        // Typing event relays to partner only.
        const typingPromise = waitForJsonEvent(nathalyWs);
        let senderGotTyping = false;
        const onSenderMsg = () => {
          senderGotTyping = true;
        };
        thiagoWs.on('message', onSenderMsg);
        thiagoWs.send(JSON.stringify({ type: 'typing', isTyping: true }));
        expect(await typingPromise).toEqual({
          type: 'chat_typing',
          username: 'thiago',
          isTyping: true,
        });
        await new Promise((resolve) => setTimeout(resolve, 25));
        thiagoWs.off('message', onSenderMsg);
        expect(senderGotTyping).toBe(false);

        // chat_focus updates RealtimeHub state and clears on real TCP disconnect.
        const address = await app.listen({ port: 0, host: '127.0.0.1' });
        const wsUrl = `${address.replace(/^http/, 'ws')}/api/ws`;
        const liveWs = new WebSocket(wsUrl, {
          headers: {
            cookie: thiagoCookie,
            origin: 'https://nos.example',
          },
        });
        await new Promise<void>((resolve, reject) => {
          liveWs.once('open', () => resolve());
          liveWs.once('error', reject);
        });
        liveWs.send(JSON.stringify({ type: 'chat_focus', focused: true }));
        await new Promise((resolve) => setTimeout(resolve, 25));
        expect(realtimeHub.isChatFocused(thiagoUser.id)).toBe(true);

        const closedPromise = new Promise<void>((resolve) => {
          liveWs.once('close', () => resolve());
        });
        liveWs.close();
        await closedPromise;
        await new Promise((resolve) => setTimeout(resolve, 25));
        expect(realtimeHub.isChatFocused(thiagoUser.id)).toBe(false);
      } finally {
        thiagoWs.close();
        nathalyWs.close();
      }
    } finally {
      await app.close();
    }
  });

  it('delivers presets and custom push to multiple devices, emits WS notification_received, logs history, and prunes 410/404 endpoints', async () => {
    const sentCalls: Array<{
      endpoint: string;
      payload: Record<string, unknown>;
      options?: RequestOptions;
    }> = [];
    let failGone = false;
    let failServerError = false;

    const sendWebPush: WebPushSendFn = async (
      subscription,
      payload,
      options,
    ) => {
      sentCalls.push({
        endpoint: subscription.endpoint,
        payload: JSON.parse(payload) as Record<string, unknown>,
        options,
      });
      if (failGone && subscription.endpoint === 'https://push.example/nathaly-stale') {
        const err = Object.assign(new Error('Gone'), { statusCode: 410 });
        throw err;
      }
      if (
        failServerError &&
        subscription.endpoint === 'https://push.example/nathaly-stale'
      ) {
        const err = Object.assign(new Error('Temporary'), { statusCode: 500 });
        throw err;
      }
      return { statusCode: 201 };
    };

    const {
      app,
      pushRepo,
      thiagoCookie,
      nathalyCookie,
      nathalyUser,
    } = await setupApp({
      env: {
        VAPID_PUBLIC_KEY: 'test-vapid-public-key',
        VAPID_PRIVATE_KEY: 'test-vapid-private-key',
        VAPID_SUBJECT: 'mailto:nos@example.com',
      },
      sendWebPush,
    });

    try {
      const vapidRes = await app.inject({
        method: 'GET',
        url: '/api/push/vapid-public-key',
        headers: { cookie: nathalyCookie },
      });
      expect(vapidRes.statusCode).toBe(200);
      expect(vapidRes.json()).toEqual({ publicKey: 'test-vapid-public-key' });

      // Subscribe 2 devices for Nathaly.
      const sub1 = await app.inject({
        method: 'POST',
        url: '/api/push/subscribe',
        headers: { cookie: nathalyCookie },
        payload: {
          endpoint: 'https://push.example/nathaly-healthy',
          keys: { p256dh: 'p1', auth: 'a1' },
          deviceLabel: 'iPhone 17 Pro',
        },
      });
      const sub2 = await app.inject({
        method: 'POST',
        url: '/api/push/subscribe',
        headers: { cookie: nathalyCookie },
        payload: {
          endpoint: 'https://push.example/nathaly-stale',
          keys: { p256dh: 'p2', auth: 'a2' },
          deviceLabel: 'Galaxy S',
        },
      });
      expect(sub1.statusCode).toBe(200);
      expect(sub2.statusCode).toBe(200);

      // Connect Nathaly over WS to observe notification_received in real time.
      const nathalyWs = await app.injectWS('/api/ws', {
        headers: { cookie: nathalyCookie },
      });

      try {
        // 1) Thiago sends first default quick preset -> both devices + WS + history log.
        const preset = DEFAULT_QUICK_NOTIFICATIONS[0]!;
        const wsPresetPromise = waitForJsonEvent(nathalyWs);
        const sendPresetRes = await app.inject({
          method: 'POST',
          url: `/api/notifications/presets/${preset.id}/send`,
          headers: { cookie: thiagoCookie },
        });
        expect(sendPresetRes.statusCode).toBe(201);
        const presetLog = sendPresetRes.json() as NotificationLogDto;
        expect(presetLog).toMatchObject({
          senderUsername: 'thiago',
          recipientUsername: 'nathaly',
          title: preset.title,
          body: preset.body,
          category: 'quick_preset',
          deepLink: '/app/hub/notificacoes',
        });

        expect(await wsPresetPromise).toEqual({
          type: 'notification_received',
          notification: presetLog,
        });
        expect(sentCalls).toHaveLength(2);
        expect(sentCalls.map((c) => c.endpoint).sort()).toEqual([
          'https://push.example/nathaly-healthy',
          'https://push.example/nathaly-stale',
        ]);
        for (const call of sentCalls) {
          expect(call.payload).toMatchObject({
            title: preset.title,
            body: preset.body,
            deepLink: '/app/hub/notificacoes',
          });
          expect(call.options).toEqual({
            vapidDetails: {
              subject: 'mailto:nos@example.com',
              publicKey: 'test-vapid-public-key',
              privateKey: 'test-vapid-private-key',
            },
            timeout: 10_000,
          });
        }

        // 2) Transient 500 must NOT delete the subscription and still delivers to healthy device.
        sentCalls.length = 0;
        failServerError = true;
        const customTransientRes = await app.inject({
          method: 'POST',
          url: '/api/notifications/custom',
          headers: { cookie: thiagoCookie },
          payload: { title: 'Cheguei', body: 'Estou na porta' },
        });
        expect(customTransientRes.statusCode).toBe(201);
        expect(sentCalls).toHaveLength(2);
        expect(
          await pushRepo.listSubscriptionsForUser(nathalyUser.id),
        ).toHaveLength(2);

        // 3) 410 Gone prunes ONLY the stale endpoint while healthy device remains & receives payload.
        sentCalls.length = 0;
        failServerError = false;
        failGone = true;
        const customGoneRes = await app.inject({
          method: 'POST',
          url: '/api/notifications/custom',
          headers: { cookie: thiagoCookie },
          payload: { title: 'Boa noite', body: 'Dorme bem, amor' },
        });
        expect(customGoneRes.statusCode).toBe(201);
        expect(sentCalls).toHaveLength(2);
        const remainingSubs = await pushRepo.listSubscriptionsForUser(
          nathalyUser.id,
        );
        expect(remainingSubs.map((s) => s.endpoint)).toEqual([
          'https://push.example/nathaly-healthy',
        ]);

        // 4) Subsequent push only targets the remaining healthy subscription.
        sentCalls.length = 0;
        await app.inject({
          method: 'POST',
          url: '/api/notifications/custom',
          headers: { cookie: thiagoCookie },
          payload: { title: 'Bom dia', body: 'Café pronto' },
        });
        expect(sentCalls).toHaveLength(1);
        expect(sentCalls[0]?.endpoint).toBe(
          'https://push.example/nathaly-healthy',
        );

        // 5) History returns all 4 notifications newest-first and honors ?limit=.
        const historyRes = await app.inject({
          method: 'GET',
          url: '/api/notifications/history?limit=2',
          headers: { cookie: nathalyCookie },
        });
        expect(historyRes.statusCode).toBe(200);
        const { history } = historyRes.json() as {
          history: NotificationLogDto[];
        };
        expect(history).toHaveLength(2);
        expect(history[0]?.title).toBe('Bom dia');
        expect(history[1]?.title).toBe('Boa noite');

        // 6) Thiago cannot delete Nathaly's subscription; Nathaly can delete her own.
        await app.inject({
          method: 'DELETE',
          url: '/api/push/subscribe',
          headers: { cookie: thiagoCookie },
          payload: { endpoint: 'https://push.example/nathaly-healthy' },
        });
        expect(
          await pushRepo.listSubscriptionsForUser(nathalyUser.id),
        ).toHaveLength(1);

        await app.inject({
          method: 'DELETE',
          url: '/api/push/subscribe',
          headers: { cookie: nathalyCookie },
          payload: { endpoint: 'https://push.example/nathaly-healthy' },
        });
        expect(
          await pushRepo.listSubscriptionsForUser(nathalyUser.id),
        ).toHaveLength(0);
      } finally {
        nathalyWs.close();
      }
    } finally {
      await app.close();
    }
  });

  it('prunes 404 Not Found endpoints as well and supports full quick notification preset CRUD + UUID 404 checks', async () => {
    const sendWebPush: WebPushSendFn = async (sub) => {
      if (sub.endpoint === 'https://push.example/missing-404') {
        throw Object.assign(new Error('Not Found'), { statusCode: 404 });
      }
      return { statusCode: 201 };
    };

    const { app, pushRepo, pushService, thiagoCookie, nathalyCookie, nathalyUser } =
      await setupApp({ sendWebPush });
    try {
      // Idempotent seeding leaves exactly DEFAULT_QUICK_NOTIFICATIONS count.
      await pushService.seedDefaultPresets();
      const initialRes = await app.inject({
        method: 'GET',
        url: '/api/notifications/presets',
        headers: { cookie: thiagoCookie },
      });
      expect(initialRes.statusCode).toBe(200);
      const { presets: initialPresets } = initialRes.json() as {
        presets: QuickNotificationDto[];
      };
      expect(initialPresets).toHaveLength(DEFAULT_QUICK_NOTIFICATIONS.length);

      // Create preset.
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/notifications/presets',
        headers: { cookie: thiagoCookie },
        payload: {
          title: 'Café da tarde',
          body: 'Quer um cafézinho?',
          icon: 'coffee',
          sortOrder: 10,
        },
      });
      expect(createRes.statusCode).toBe(201);
      const created = createRes.json() as QuickNotificationDto;
      expect(created).toMatchObject({
        title: 'Café da tarde',
        body: 'Quer um cafézinho?',
        icon: 'coffee',
        sortOrder: 10,
      });

      // Update preset.
      const patchRes = await app.inject({
        method: 'PATCH',
        url: `/api/notifications/presets/${created.id}`,
        headers: { cookie: nathalyCookie },
        payload: { title: 'Café e bolo' },
      });
      expect(patchRes.statusCode).toBe(200);
      expect(patchRes.json()).toMatchObject({
        id: created.id,
        title: 'Café e bolo',
        body: 'Quer um cafézinho?',
        icon: 'coffee',
      });

      // Non-UUID & missing IDs return 404.
      expect(
        (
          await app.inject({
            method: 'PATCH',
            url: '/api/notifications/presets/not-a-uuid',
            headers: { cookie: thiagoCookie },
            payload: { title: 'X' },
          })
        ).statusCode,
      ).toBe(404);
      expect(
        (
          await app.inject({
            method: 'DELETE',
            url: '/api/notifications/presets/not-a-uuid',
            headers: { cookie: thiagoCookie },
          })
        ).statusCode,
      ).toBe(404);
      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/api/notifications/presets/not-a-uuid/send',
            headers: { cookie: thiagoCookie },
          })
        ).statusCode,
      ).toBe(404);
      expect(
        (
          await app.inject({
            method: 'POST',
            url: `/api/notifications/presets/${randomUUID()}/send`,
            headers: { cookie: thiagoCookie },
          })
        ).statusCode,
      ).toBe(404);

      // 404 from Web Push prunes subscription.
      await pushRepo.upsertSubscription(nathalyUser.id, {
        endpoint: 'https://push.example/missing-404',
        keys: { p256dh: 'p404', auth: 'a404' },
      });
      const sendRes = await app.inject({
        method: 'POST',
        url: `/api/notifications/presets/${created.id}/send`,
        headers: { cookie: thiagoCookie },
      });
      expect(sendRes.statusCode).toBe(201);
      expect(await pushRepo.listSubscriptionsForUser(nathalyUser.id)).toHaveLength(0);

      // Delete preset.
      const deleteRes = await app.inject({
        method: 'DELETE',
        url: `/api/notifications/presets/${created.id}`,
        headers: { cookie: thiagoCookie },
      });
      expect(deleteRes.statusCode).toBe(200);
      expect(deleteRes.json()).toEqual({ ok: true });
      expect(
        (
          await app.inject({
            method: 'DELETE',
            url: `/api/notifications/presets/${created.id}`,
            headers: { cookie: thiagoCookie },
          })
        ).statusCode,
      ).toBe(404);
    } finally {
      await app.close();
    }
  });

  it('gracefully no-ops Web Push when VAPID env vars are unset and rate-limits custom/preset sends', async () => {
    const { app, thiagoCookie, nathalyCookie } = await setupApp({
      sendWebPush: null,
      pushRateLimit: { max: 2, timeWindow: '1 minute' },
    });
    try {
      const vapidRes = await app.inject({
        method: 'GET',
        url: '/api/push/vapid-public-key',
        headers: { cookie: thiagoCookie },
      });
      expect(vapidRes.statusCode).toBe(200);
      expect(vapidRes.json()).toEqual({ publicKey: null });

      // Subscribing still succeeds even without VAPID configured.
      const subRes = await app.inject({
        method: 'POST',
        url: '/api/push/subscribe',
        headers: { cookie: nathalyCookie },
        payload: {
          endpoint: 'https://push.example/no-vapid',
          keys: { p256dh: 'p', auth: 'a' },
        },
      });
      expect(subRes.statusCode).toBe(200);

      const presetId = DEFAULT_QUICK_NOTIFICATIONS[0]!.id;
      const first = await app.inject({
        method: 'POST',
        url: `/api/notifications/presets/${presetId}/send`,
        headers: { cookie: thiagoCookie },
        remoteAddress: '198.51.100.10',
      });
      expect(first.statusCode).toBe(201);

      const second = await app.inject({
        method: 'POST',
        url: '/api/notifications/custom',
        headers: { cookie: thiagoCookie },
        remoteAddress: '198.51.100.10',
        payload: { title: 'Oi', body: 'Tudo ótimo' },
      });
      expect(second.statusCode).toBe(201);

      const blocked = await app.inject({
        method: 'POST',
        url: '/api/notifications/custom',
        headers: { cookie: thiagoCookie },
        remoteAddress: '198.51.100.10',
        payload: { title: 'Spam', body: 'Bloqueado' },
      });
      expect(blocked.statusCode).toBe(429);

      const otherIp = await app.inject({
        method: 'POST',
        url: '/api/notifications/custom',
        headers: { cookie: thiagoCookie },
        remoteAddress: '198.51.100.11',
        payload: { title: 'Outro IP', body: 'Passou' },
      });
      expect(otherIp.statusCode).toBe(201);
    } finally {
      await app.close();
    }
  });

  it('passes per-call vapidDetails and timeout: 10_000 to webpush.sendNotification without mutating global setVapidDetails, and logs rejected pruning promises', async () => {
    const setVapidSpy = vi.spyOn(webpush, 'setVapidDetails');
    const sendNotificationSpy = vi
      .spyOn(webpush, 'sendNotification')
      .mockResolvedValue({ statusCode: 201, body: '', headers: {} });

    const env = loadEnv({
      NODE_ENV: 'test',
      VAPID_PUBLIC_KEY: 'per-call-pub',
      VAPID_PRIVATE_KEY: 'per-call-priv',
      VAPID_SUBJECT: 'mailto:per-call@example.com',
    });
    const authRepo = createInMemoryAuthRepository();
    const authService = createAuthService(authRepo);
    await authService.seedCoupleUsers({
      thiago: 'thiago-strong-password',
      nathaly: 'nathaly-strong-password',
    });
    const [thiagoUser, nathalyUser] = authRepo.getUsers();
    const pushRepo = createInMemoryPushRepository({
      getUsers: () => authRepo.getUsers(),
    });
    await pushRepo.upsertSubscription(nathalyUser!.id, {
      endpoint: 'https://push.example/per-call-device',
      keys: { p256dh: 'p-key', auth: 'a-key' },
    });

    const pushService = createPushService(pushRepo, { env });
    expect(setVapidSpy).not.toHaveBeenCalled();

    await pushService.notifyPartner({
      senderId: thiagoUser!.id,
      recipientId: nathalyUser!.id,
      title: 'Oi',
      body: 'Teste',
      category: 'custom',
      deepLink: '/app/hub/notificacoes',
    });

    expect(sendNotificationSpy).toHaveBeenCalledTimes(1);
    expect(sendNotificationSpy.mock.calls[0]?.[2]).toEqual({
      vapidDetails: {
        subject: 'mailto:per-call@example.com',
        publicKey: 'per-call-pub',
        privateKey: 'per-call-priv',
      },
      timeout: 10_000,
    });
    setVapidSpy.mockRestore();
    sendNotificationSpy.mockRestore();

    // Rejected pruning promise logs error without throwing.
    const logger = {
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    };
    const pruneFailRepo = createInMemoryPushRepository({
      getUsers: () => authRepo.getUsers(),
    });
    await pruneFailRepo.upsertSubscription(nathalyUser!.id, {
      endpoint: 'https://push.example/stale-prune-fail',
      keys: { p256dh: 'p', auth: 'a' },
    });
    vi.spyOn(pruneFailRepo, 'deleteSubscriptionByEndpoint').mockRejectedValue(
      new Error('db prune failure'),
    );
    const pruneFailService = createPushService(pruneFailRepo, {
      env,
      logger,
      sendWebPush: async () => {
        throw Object.assign(new Error('Gone'), { statusCode: 410 });
      },
    });

    await expect(
      pruneFailService.notifyPartner({
        senderId: thiagoUser!.id,
        recipientId: nathalyUser!.id,
        title: 'Oi',
        body: 'Prune test',
        category: 'custom',
        deepLink: '/app/hub/notificacoes',
      }),
    ).resolves.toMatchObject({ title: 'Oi' });
    expect(logger.error).toHaveBeenCalledWith(
      'Failed to prune stale push subscription',
      { error: 'db prune failure' },
    );
  });
});
