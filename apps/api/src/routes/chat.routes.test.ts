import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  chatMediaItemDtoSchema,
  chatMessageDtoSchema,
  type ChatMediaItemDto,
  type ChatMessageDto,
  type WsServerEvent,
} from '@nos/shared';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type WebSocket from 'ws';
import { buildApp } from '../app.js';
import { loadEnv } from '../config/env.js';
import {
  createAuthService,
  SESSION_COOKIE_NAME,
} from '../services/auth.service.js';
import { createInMemoryAuthRepository } from '../services/auth.test-helpers.js';
import { createChatService } from '../services/chat.service.js';
import { createInMemoryChatRepository } from '../services/chat.test-helpers.js';
import { createMediaService } from '../services/media.service.js';
import { createInMemoryMediaRepository } from '../services/media.test-helpers.js';
import {
  createPushService,
  type PushService,
  type WebPushSendFn,
} from '../services/push.service.js';
import { createInMemoryPushRepository } from '../services/push.test-helpers.js';
import { createRealtimeHub } from '../services/realtime.hub.js';

const tempDirs: string[] = [];

function createTempUploadDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'nos-chat-routes-'));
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

async function createSamplePng(width = 64, height = 48): Promise<Buffer> {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 255, g: 77, b: 148 },
    },
  })
    .png()
    .toBuffer();
}

function waitForJsonEvent(
  ws: WebSocket,
  timeoutMs = 2000,
): Promise<WsServerEvent> {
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
  sendWebPush?: WebPushSendFn;
  now?: () => Date;
  notifyPartnerOverride?: PushService['notifyPartner'];
} = {}) {
  const uploadDir = createTempUploadDir();
  const env = loadEnv({
    NODE_ENV: 'test',
    APP_URL: 'https://nos.example',
    UPLOAD_DIR: uploadDir,
    VAPID_PUBLIC_KEY: 'test-vapid-public',
    VAPID_PRIVATE_KEY: 'test-vapid-private',
    VAPID_SUBJECT: 'mailto:nos@example.com',
  });

  const authRepo = createInMemoryAuthRepository();
  const authService = createAuthService(authRepo);
  await authService.seedCoupleUsers({
    thiago: 'thiago-strong-password',
    nathaly: 'nathaly-strong-password',
  });

  const mediaRepo = createInMemoryMediaRepository();
  const mediaService = createMediaService(mediaRepo, { uploadDir });
  const realtimeHub = createRealtimeHub();
  const pushRepo = createInMemoryPushRepository({
    getUsers: () => authRepo.getUsers(),
    now: overrides.now,
  });
  const sendWebPushMock = vi.fn<WebPushSendFn>(async () => ({ statusCode: 201 }));
  const basePushService = createPushService(pushRepo, {
    env,
    realtimeHub,
    sendWebPush: overrides.sendWebPush ?? sendWebPushMock,
  });
  const notifyPartnerSpy = overrides.notifyPartnerOverride
    ? vi.fn(overrides.notifyPartnerOverride)
    : vi.spyOn(basePushService, 'notifyPartner');

  const pushServiceForChat: Pick<PushService, 'notifyPartner'> = {
    notifyPartner: notifyPartnerSpy,
  };

  const chatRepo = createInMemoryChatRepository({
    getUsers: () => authRepo.getUsers(),
    mediaRepo,
    now: overrides.now,
  });
  const chatService = createChatService(chatRepo, {
    mediaRepo,
    realtimeHub,
    pushService: pushServiceForChat,
    now: overrides.now,
  });

  const app = buildApp({
    env,
    authService,
    mediaService,
    realtimeHub,
    pushService: basePushService,
    chatService,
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

  const uploadImage = async (
    cookie: string,
    scope: string,
    width = 64,
    height = 48,
  ): Promise<string> => {
    const data = await createSamplePng(width, height);
    const { payload, contentType } = buildMultipartPayload({
      boundary: `----nos-chat-${randomUUID()}`,
      scope,
      data,
    });
    const res = await app.inject({
      method: 'POST',
      url: '/api/media/upload',
      headers: { cookie, 'content-type': contentType },
      payload,
    });
    expect(res.statusCode).toBe(201);
    return (res.json() as { id: string }).id;
  };

  const thiagoCookie = await login('thiago', 'thiago-strong-password');
  const nathalyCookie = await login('nathaly', 'nathaly-strong-password');
  const users = authRepo.getUsers();
  const thiagoUser = users.find((user) => user.username === 'thiago')!;
  const nathalyUser = users.find((user) => user.username === 'nathaly')!;

  return {
    app,
    mediaRepo,
    realtimeHub,
    pushRepo,
    chatRepo,
    sendWebPushMock,
    notifyPartnerSpy,
    thiagoCookie,
    nathalyCookie,
    thiagoUser,
    nathalyUser,
    uploadImage,
  };
}

describe('Private 1:1 couple chat routes', () => {
  it('rejects unauthenticated requests to all /api/chat/* endpoints with 401', async () => {
    const { app } = await setupApp();
    try {
      expect(
        (await app.inject({ method: 'GET', url: '/api/chat/messages' }))
          .statusCode,
      ).toBe(401);
      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/api/chat/messages',
            payload: { body: 'Oi amor' },
          })
        ).statusCode,
      ).toBe(401);
      expect(
        (await app.inject({ method: 'POST', url: '/api/chat/read' }))
          .statusCode,
      ).toBe(401);
      expect(
        (await app.inject({ method: 'GET', url: '/api/chat/media' }))
          .statusCode,
      ).toBe(401);
    } finally {
      await app.close();
    }
  });

  it('uploads private_chat photo, sends message, broadcasts chat_message, populates /api/chat/media, deduplicates mediaIds, and blocks unauthenticated media access', async () => {
    const { app, thiagoCookie, nathalyCookie, uploadImage } = await setupApp();
    try {
      const photoId = await uploadImage(thiagoCookie, 'private_chat', 80, 60);
      const secondPhotoId = await uploadImage(
        nathalyCookie,
        'private_chat',
        90,
        70,
      );

      const nathalyWs = await app.injectWS('/api/ws', {
        headers: { cookie: nathalyCookie },
      });
      const thiagoWs = await app.injectWS('/api/ws', {
        headers: { cookie: thiagoCookie },
      });

      try {
        const wsNathalyEvent = waitForJsonEvent(nathalyWs);
        const wsThiagoEvent = waitForJsonEvent(thiagoWs);

        // Send mixed-case duplicate photoId in mediaIds to confirm case-insensitive deduplication without PK error.
        const sendRes = await app.inject({
          method: 'POST',
          url: '/api/chat/messages',
          headers: { cookie: thiagoCookie },
          payload: {
            body: 'Olha essa foto!',
            mediaIds: [photoId.toLowerCase(), photoId.toUpperCase()],
          },
        });
        expect(sendRes.statusCode).toBe(201);
        const message = chatMessageDtoSchema.parse(
          sendRes.json(),
        ) as ChatMessageDto;
        expect(message.sender.username).toBe('thiago');
        expect(message.body).toBe('Olha essa foto!');
        expect(message.readAt).toBeNull();
        expect(message.media).toHaveLength(1);
        expect(message.media[0]).toMatchObject({
          id: photoId,
          url: `/api/media/${photoId}`,
          width: 80,
          height: 60,
        });

        expect(await wsNathalyEvent).toEqual({
          type: 'chat_message',
          message,
        });
        expect(await wsThiagoEvent).toEqual({
          type: 'chat_message',
          message,
        });

        // Photo-only reply from Nathaly.
        const replyRes = await app.inject({
          method: 'POST',
          url: '/api/chat/messages',
          headers: { cookie: nathalyCookie },
          payload: { body: '   ', mediaIds: [secondPhotoId] },
        });
        expect(replyRes.statusCode).toBe(201);
        const replyMessage = chatMessageDtoSchema.parse(replyRes.json());
        expect(replyMessage.body).toBe('');
        expect(replyMessage.media.map((m) => m.id)).toEqual([secondPhotoId]);

        // Unauthenticated GET /api/media/:photoId MUST return 401; authenticated returns 200.
        expect(
          (
            await app.inject({
              method: 'GET',
              url: `/api/media/${photoId}`,
            })
          ).statusCode,
        ).toBe(401);
        expect(
          (
            await app.inject({
              method: 'GET',
              url: `/api/media/${photoId}`,
              headers: { cookie: nathalyCookie },
            })
          ).statusCode,
        ).toBe(200);

        // Shared media gallery returns items newest-first.
        const mediaRes = await app.inject({
          method: 'GET',
          url: '/api/chat/media?limit=60',
          headers: { cookie: thiagoCookie },
        });
        expect(mediaRes.statusCode).toBe(200);
        const { items } = mediaRes.json() as { items: ChatMediaItemDto[] };
        expect(items).toHaveLength(2);
        const parsedFirst = chatMediaItemDtoSchema.parse(items[0]);
        const parsedSecond = chatMediaItemDtoSchema.parse(items[1]);
        expect(parsedFirst).toMatchObject({
          id: secondPhotoId,
          messageId: replyMessage.id,
          url: `/api/media/${secondPhotoId}`,
          width: 90,
          height: 70,
          sender: { username: 'nathaly' },
        });
        expect(parsedSecond).toMatchObject({
          id: photoId,
          messageId: message.id,
          url: `/api/media/${photoId}`,
          width: 80,
          height: 60,
          sender: { username: 'thiago' },
        });
      } finally {
        nathalyWs.close();
        thiagoWs.close();
      }
    } finally {
      await app.close();
    }
  });

  it('rejects post-scoped, private_avatar-scoped, missing, non-UUID mediaIds and empty messages with 400', async () => {
    const { app, thiagoCookie, uploadImage } = await setupApp();
    try {
      const postMediaId = await uploadImage(thiagoCookie, 'post');
      const avatarMediaId = await uploadImage(thiagoCookie, 'private_avatar');

      const badPayloads = [
        { body: 'Post photo', mediaIds: [postMediaId] },
        { body: 'Avatar photo', mediaIds: [avatarMediaId] },
        { body: 'Missing photo', mediaIds: [randomUUID()] },
        { body: 'Invalid id', mediaIds: ['not-a-uuid'] },
        { body: '   ', mediaIds: [] },
      ];

      for (const payload of badPayloads) {
        const res = await app.inject({
          method: 'POST',
          url: '/api/chat/messages',
          headers: { cookie: thiagoCookie },
          payload,
        });
        expect(res.statusCode).toBe(400);
      }
    } finally {
      await app.close();
    }
  });

  it('suppresses Web Push when recipient has chat focused, delivers with /app/chat deepLink when unfocused, and never returns 500 if push fails', async () => {
    const {
      app,
      realtimeHub,
      pushRepo,
      sendWebPushMock,
      notifyPartnerSpy,
      thiagoCookie,
      nathalyCookie,
      nathalyUser,
      uploadImage,
    } = await setupApp();

    try {
      await pushRepo.upsertSubscription(nathalyUser.id, {
        endpoint: 'https://push.example/nathaly-phone',
        keys: { p256dh: 'p-key', auth: 'a-key' },
        deviceLabel: 'Phone',
      });

      const nathalyWs = await app.injectWS('/api/ws', {
        headers: { cookie: nathalyCookie },
      });

      try {
        // Focus chat on Nathaly's WS connection.
        nathalyWs.send(JSON.stringify({ type: 'chat_focus', focused: true }));
        await new Promise((resolve) => setTimeout(resolve, 25));
        expect(realtimeHub.isChatFocused(nathalyUser.id)).toBe(true);

        const focusedRes = await app.inject({
          method: 'POST',
          url: '/api/chat/messages',
          headers: { cookie: thiagoCookie },
          payload: { body: 'Você está vendo?' },
        });
        expect(focusedRes.statusCode).toBe(201);
        expect(notifyPartnerSpy).not.toHaveBeenCalled();
        expect(sendWebPushMock).not.toHaveBeenCalled();

        // Unfocus chat -> push MUST be delivered with deepLink: '/app/chat'.
        nathalyWs.send(JSON.stringify({ type: 'chat_focus', focused: false }));
        await new Promise((resolve) => setTimeout(resolve, 25));
        expect(realtimeHub.isChatFocused(nathalyUser.id)).toBe(false);

        const longBody = 'a'.repeat(160);
        const unfocusedTextRes = await app.inject({
          method: 'POST',
          url: '/api/chat/messages',
          headers: { cookie: thiagoCookie },
          payload: { body: longBody },
        });
        expect(unfocusedTextRes.statusCode).toBe(201);
        expect(notifyPartnerSpy).toHaveBeenCalledTimes(1);
        expect(notifyPartnerSpy).toHaveBeenLastCalledWith({
          senderId: expect.any(String),
          recipientId: nathalyUser.id,
          title: 'Thiago',
          body: `${'a'.repeat(119)}…`,
          category: 'chat',
          deepLink: '/app/chat',
        });
        expect(sendWebPushMock).toHaveBeenCalledTimes(1);
        const pushPayload = JSON.parse(
          sendWebPushMock.mock.calls[0]![1],
        ) as Record<string, unknown>;
        expect(pushPayload).toMatchObject({
          title: 'Thiago',
          deepLink: '/app/chat',
        });

        const emojiBody = `${'a'.repeat(118)}🎉extra`;
        const emojiRes = await app.inject({
          method: 'POST',
          url: '/api/chat/messages',
          headers: { cookie: thiagoCookie },
          payload: { body: emojiBody },
        });
        expect(emojiRes.statusCode).toBe(201);
        expect(notifyPartnerSpy).toHaveBeenLastCalledWith(
          expect.objectContaining({
            body: `${'a'.repeat(118)}🎉…`,
            deepLink: '/app/chat',
          }),
        );

        // Photo-only previews: 1 photo vs multiple photos.
        const p1 = await uploadImage(thiagoCookie, 'private_chat');
        const p2 = await uploadImage(thiagoCookie, 'private_chat');
        const p3 = await uploadImage(thiagoCookie, 'private_chat');

        expect(
          (
            await app.inject({
              method: 'POST',
              url: '/api/chat/messages',
              headers: { cookie: thiagoCookie },
              payload: { body: '', mediaIds: [p1] },
            })
          ).statusCode,
        ).toBe(201);
        expect(notifyPartnerSpy).toHaveBeenLastCalledWith(
          expect.objectContaining({
            body: 'Enviou uma foto',
            deepLink: '/app/chat',
          }),
        );

        expect(
          (
            await app.inject({
              method: 'POST',
              url: '/api/chat/messages',
              headers: { cookie: thiagoCookie },
              payload: { body: '', mediaIds: [p2, p3] },
            })
          ).statusCode,
        ).toBe(201);
        expect(notifyPartnerSpy).toHaveBeenLastCalledWith(
          expect.objectContaining({
            body: 'Enviou 2 fotos',
            deepLink: '/app/chat',
          }),
        );
      } finally {
        nathalyWs.close();
      }
    } finally {
      await app.close();
    }

    // Separate app instance where notifyPartner throws unexpectedly -> still returns 201 and broadcasts WS.
    const failingSetup = await setupApp({
      notifyPartnerOverride: async () => {
        throw new Error('push provider crashed');
      },
    });
    try {
      const ws = await failingSetup.app.injectWS('/api/ws', {
        headers: { cookie: failingSetup.thiagoCookie },
      });
      try {
        const wsEvent = waitForJsonEvent(ws);
        const res = await failingSetup.app.inject({
          method: 'POST',
          url: '/api/chat/messages',
          headers: { cookie: failingSetup.thiagoCookie },
          payload: { body: 'Chegou mesmo com push falhando' },
        });
        expect(res.statusCode).toBe(201);
        const created = res.json() as ChatMessageDto;
        expect(await wsEvent).toEqual({
          type: 'chat_message',
          message: created,
        });
        expect(failingSetup.notifyPartnerSpy).toHaveBeenCalledTimes(1);
      } finally {
        ws.close();
      }
    } finally {
      await failingSetup.app.close();
    }

    // Separate app instance where findOtherPartner throws after persistence -> still returns 201 and broadcasts WS.
    const lookupFailingSetup = await setupApp();
    vi.spyOn(lookupFailingSetup.chatRepo, 'findOtherPartner').mockRejectedValue(
      new Error('partner lookup failed'),
    );
    try {
      const ws = await lookupFailingSetup.app.injectWS('/api/ws', {
        headers: { cookie: lookupFailingSetup.thiagoCookie },
      });
      try {
        const wsEvent = waitForJsonEvent(ws);
        const res = await lookupFailingSetup.app.inject({
          method: 'POST',
          url: '/api/chat/messages',
          headers: { cookie: lookupFailingSetup.thiagoCookie },
          payload: { body: 'Chegou mesmo com lookup de parceiro falhando' },
        });
        expect(res.statusCode).toBe(201);
        const created = res.json() as ChatMessageDto;
        expect(await wsEvent).toEqual({
          type: 'chat_message',
          message: created,
        });
        expect(lookupFailingSetup.notifyPartnerSpy).not.toHaveBeenCalled();
      } finally {
        ws.close();
      }
    } finally {
      await lookupFailingSetup.app.close();
    }
  });

  it('POST /api/chat/read marks only partner-sent unread messages and broadcasts chat_read only when updatedCount > 0', async () => {
    const { app, thiagoCookie, nathalyCookie } = await setupApp();
    try {
      const t1Res = await app.inject({
        method: 'POST',
        url: '/api/chat/messages',
        headers: { cookie: thiagoCookie },
        payload: { body: 'Mensagem 1 do Thiago' },
      });
      const t2Res = await app.inject({
        method: 'POST',
        url: '/api/chat/messages',
        headers: { cookie: thiagoCookie },
        payload: { body: 'Mensagem 2 do Thiago' },
      });
      const n1Res = await app.inject({
        method: 'POST',
        url: '/api/chat/messages',
        headers: { cookie: nathalyCookie },
        payload: { body: 'Resposta da Nathaly' },
      });
      expect(t1Res.statusCode).toBe(201);
      expect(t2Res.statusCode).toBe(201);
      expect(n1Res.statusCode).toBe(201);

      const thiagoWs = await app.injectWS('/api/ws', {
        headers: { cookie: thiagoCookie },
      });

      try {
        const readEventPromise = waitForJsonEvent(thiagoWs);
        const readRes = await app.inject({
          method: 'POST',
          url: '/api/chat/read',
          headers: { cookie: nathalyCookie },
        });
        expect(readRes.statusCode).toBe(200);
        const readBody = readRes.json() as {
          readAt: string;
          updatedCount: number;
        };
        expect(readBody.updatedCount).toBe(2);
        expect(new Date(readBody.readAt).toISOString()).toBe(readBody.readAt);

        expect(await readEventPromise).toEqual({
          type: 'chat_read',
          readerUsername: 'nathaly',
          readAt: readBody.readAt,
        });

        // Verify only Thiago's messages have readAt set; Nathaly's own message remains null.
        const listRes = await app.inject({
          method: 'GET',
          url: '/api/chat/messages?limit=10',
          headers: { cookie: thiagoCookie },
        });
        const { messages } = listRes.json() as { messages: ChatMessageDto[] };
        const byBody = new Map(messages.map((m) => [m.body, m]));
        expect(byBody.get('Mensagem 1 do Thiago')?.readAt).toBe(readBody.readAt);
        expect(byBody.get('Mensagem 2 do Thiago')?.readAt).toBe(readBody.readAt);
        expect(byBody.get('Resposta da Nathaly')?.readAt).toBeNull();

        // Calling read again with zero unread partner messages must NOT broadcast chat_read.
        let unexpectedEvent = false;
        const onMsg = () => {
          unexpectedEvent = true;
        };
        thiagoWs.on('message', onMsg);
        const secondReadRes = await app.inject({
          method: 'POST',
          url: '/api/chat/read',
          headers: { cookie: nathalyCookie },
        });
        expect(secondReadRes.statusCode).toBe(200);
        expect(secondReadRes.json()).toMatchObject({ updatedCount: 0 });
        await new Promise((resolve) => setTimeout(resolve, 25));
        thiagoWs.off('message', onMsg);
        expect(unexpectedEvent).toBe(false);
      } finally {
        thiagoWs.close();
      }
    } finally {
      await app.close();
    }
  });

  it('paginates with before + limit without duplicates or skips even when timestamps tie', async () => {
    const fixedTime = new Date('2026-12-28T19:00:00.000Z');
    const { app, thiagoCookie, nathalyCookie } = await setupApp({
      now: () => fixedTime,
    });

    try {
      const createdIds: string[] = [];
      for (let i = 1; i <= 5; i++) {
        const res = await app.inject({
          method: 'POST',
          url: '/api/chat/messages',
          headers: { cookie: i % 2 === 1 ? thiagoCookie : nathalyCookie },
          payload: { body: `Msg ${i}` },
        });
        expect(res.statusCode).toBe(201);
        createdIds.push((res.json() as ChatMessageDto).id);
      }

      const collectedIds: string[] = [];
      let cursor: string | null = null;
      let pages = 0;

      do {
        const url = cursor
          ? `/api/chat/messages?limit=2&before=${encodeURIComponent(cursor)}`
          : '/api/chat/messages?limit=2';
        const res = await app.inject({
          method: 'GET',
          url,
          headers: { cookie: thiagoCookie },
        });
        expect(res.statusCode).toBe(200);
        const page = res.json() as {
          messages: ChatMessageDto[];
          nextCursor: string | null;
        };
        expect(page.messages.length).toBeGreaterThan(0);
        expect(page.messages.length).toBeLessThanOrEqual(2);

        // Within each page, messages are sorted oldest-to-newest (by createdAt, id).
        for (let i = 1; i < page.messages.length; i++) {
          const prev = page.messages[i - 1]!;
          const curr = page.messages[i]!;
          expect(prev.id < curr.id).toBe(true);
        }

        // Prepend older page onto collected timeline.
        collectedIds.unshift(...page.messages.map((m) => m.id));
        cursor = page.nextCursor;
        pages += 1;
      } while (cursor !== null && pages < 10);

      expect(pages).toBe(3);
      expect(collectedIds).toHaveLength(5);
      expect(new Set(collectedIds).size).toBe(5);
      expect([...collectedIds].sort()).toEqual([...createdIds].sort());

      // Malformed non-UUID cursor returns 400; valid unknown UUID returns empty page.
      expect(
        (
          await app.inject({
            method: 'GET',
            url: '/api/chat/messages?before=not-a-uuid',
            headers: { cookie: thiagoCookie },
          })
        ).statusCode,
      ).toBe(400);

      const unknownRes = await app.inject({
        method: 'GET',
        url: `/api/chat/messages?before=${randomUUID()}`,
        headers: { cookie: thiagoCookie },
      });
      expect(unknownRes.statusCode).toBe(200);
      expect(unknownRes.json()).toEqual({ messages: [], nextCursor: null });
    } finally {
      await app.close();
    }
  });
});
