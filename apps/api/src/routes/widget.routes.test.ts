import { randomUUID } from 'node:crypto';
import {
  widgetSummaryDtoSchema,
  widgetTokenCreatedDtoSchema,
  widgetTokenDtoSchema,
  type WidgetTokenDto,
} from '@nos/shared';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadEnv } from '../config/env.js';
import { hashToken } from '../lib/crypto.js';
import {
  createAuthService,
  SESSION_COOKIE_NAME,
} from '../services/auth.service.js';
import { createInMemoryAuthRepository } from '../services/auth.test-helpers.js';
import { createCalendarService } from '../services/calendar.service.js';
import { createInMemoryCalendarRepository } from '../services/calendar.test-helpers.js';
import { createChatService } from '../services/chat.service.js';
import { createInMemoryChatRepository } from '../services/chat.test-helpers.js';
import { createGoogleCalendarClient } from '../services/google-calendar.client.js';
import { createInMemoryMediaRepository } from '../services/media.test-helpers.js';
import { createPostsService } from '../services/posts.service.js';
import { createInMemoryPostsRepository } from '../services/posts.test-helpers.js';
import { createShowcaseService } from '../services/showcase.service.js';
import { createInMemoryShowcaseRepository } from '../services/showcase.test-helpers.js';
import { createTimelineService } from '../services/timeline.service.js';
import { createInMemoryTimelineRepository } from '../services/timeline.test-helpers.js';
import { createWidgetService } from '../services/widget.service.js';
import { createInMemoryWidgetRepository } from '../services/widget.test-helpers.js';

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

async function setupWidgetApp() {
  let currentNow = new Date('2026-12-28T18:00:00.000Z');
  const now = () => new Date(currentNow.getTime());
  const setNow = (iso: string) => {
    currentNow = new Date(iso);
  };

  const env = loadEnv({ NODE_ENV: 'test' });
  const authRepo = createInMemoryAuthRepository();
  const authService = createAuthService(authRepo);
  await authService.seedCoupleUsers({
    thiago: 'thiago-strong-password',
    nathaly: 'nathaly-strong-password',
  });

  const mediaRepo = createInMemoryMediaRepository();
  const postsService = createPostsService(
    createInMemoryPostsRepository({
      getUsers: () => authRepo.getUsers(),
      mediaRepo,
      now,
    }),
    mediaRepo,
  );
  const timelineService = createTimelineService(
    createInMemoryTimelineRepository({
      getUsers: () => authRepo.getUsers(),
      mediaRepo,
      now,
    }),
    mediaRepo,
  );
  const showcaseService = createShowcaseService(
    createInMemoryShowcaseRepository({ now }),
    {
      mediaRepo,
      postsService,
      timelineService,
    },
  );
  const chatService = createChatService(
    createInMemoryChatRepository({
      getUsers: () => authRepo.getUsers(),
      mediaRepo,
      now,
    }),
    { mediaRepo, now },
  );
  const googleClient = createGoogleCalendarClient(env);
  const calendarService = createCalendarService(
    createInMemoryCalendarRepository({
      getUsers: () => authRepo.getUsers(),
      now,
    }),
    { env, googleClient, now },
  );

  const widgetRepo = createInMemoryWidgetRepository({ now });
  const widgetService = createWidgetService(widgetRepo, {
    showcaseService,
    chatService,
    calendarService,
    now,
  });

  const app = buildApp({
    env,
    authService,
    showcaseService,
    chatService,
    calendarService,
    widgetService,
    checkDb: async () => true,
    logger: false,
  });

  const login = async (username: 'thiago' | 'nathaly', password: string) => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username, password },
    });
    expect(res.statusCode).toBe(200);
    const cookie = cookiePair(res.headers['set-cookie']);
    const user = (res.json() as { user: { id: string; username: 'thiago' | 'nathaly'; displayName: string } }).user;
    return { cookie, user };
  };

  return {
    app,
    widgetRepo,
    showcaseService,
    chatService,
    calendarService,
    login,
    setNow,
  };
}

describe('widgetRoutes', () => {
  it('returns 401 when unauthenticated on token routes and on summary with missing or invalid credentials', async () => {
    const { app, login } = await setupWidgetApp();
    const { cookie } = await login('thiago', 'thiago-strong-password');
    const fakeId = '00000000-0000-4000-8000-000000000001';

    expect(
      (await app.inject({ method: 'GET', url: '/api/widget/tokens' }))
        .statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/widget/tokens',
          payload: { label: 'iPhone' },
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: `/api/widget/tokens/${fakeId}`,
        })
      ).statusCode,
    ).toBe(401);

    // No cookie, no bearer
    expect(
      (await app.inject({ method: 'GET', url: '/api/widget/summary' }))
        .statusCode,
    ).toBe(401);

    // Wrong bearer token
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/widget/summary',
          headers: { authorization: 'Bearer nosw_wrong-token-value' },
        })
      ).statusCode,
    ).toBe(401);

    // Malformed authorization header
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/widget/summary',
          headers: { authorization: 'Basic abc123' },
        })
      ).statusCode,
    ).toBe(401);

    // Explicit wrong bearer must NOT silently fall back to session cookie
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/widget/summary',
          headers: {
            cookie,
            authorization: 'Bearer nosw_wrong-token-value',
          },
        })
      ).statusCode,
    ).toBe(401);

    await app.close();
  });

  it('creates hashed token once, hides raw/hash on list, serves strict summary via Bearer & session, and revokes cleanly', async () => {
    const {
      app,
      widgetRepo,
      showcaseService,
      chatService,
      calendarService,
      login,
      setNow,
    } = await setupWidgetApp();

    const thiago = await login('thiago', 'thiago-strong-password');
    const nathaly = await login('nathaly', 'nathaly-strong-password');

    // Seed showcase subtitle + 5 counters (widget should return top 4)
    await showcaseService.updateCoupleSettings({
      publicSubtitle: 'Desde 2024 construindo memórias',
    });
    for (let i = 1; i <= 5; i += 1) {
      await showcaseService.createCounter(
        {
          title: `Contador ${i}`,
          mode: 'count_up',
          referenceDate: `2026-12-0${i}`,
          accentColor: 'pink',
          isPublic: i <= 2,
          sortOrder: i,
        },
        new Date('2026-12-28T18:00:00.000Z'),
      );
    }

    // Seed chat message
    setNow('2026-12-28T17:45:00.000Z');
    await chatService.sendMessage(nathaly.user, {
      body: 'Te amo! Já estou saindo para o jantar ❤️',
      mediaIds: [],
    });

    // Seed past event (ignored) and two upcoming events (nearest picked)
    setNow('2026-12-28T18:00:00.000Z');
    await calendarService.createEvent(thiago.user, {
      title: 'Evento passado',
      description: 'segredo',
      location: 'Lugar antigo',
      startsAt: '2026-12-27T20:00:00.000Z',
      endsAt: '2026-12-27T22:00:00.000Z',
      allDay: false,
      linkedIdeaId: null,
    });
    await calendarService.createEvent(thiago.user, {
      title: 'Viagem futura',
      description: null,
      location: 'Campos do Jordão',
      startsAt: '2027-01-10T12:00:00.000Z',
      endsAt: '2027-01-12T18:00:00.000Z',
      allDay: false,
      linkedIdeaId: null,
    });
    const nearestEvent = (
      await calendarService.createEvent(nathaly.user, {
        title: 'Jantar italiano',
        description: null,
        location: 'Osteria',
        startsAt: '2026-12-29T23:00:00.000Z',
        endsAt: '2026-12-30T01:00:00.000Z',
        allDay: false,
        linkedIdeaId: null,
      })
    ).event;

    // Create widget token as Thiago
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/widget/tokens',
      headers: { cookie: thiago.cookie },
      payload: { label: 'Widget Android Pixel' },
    });
    expect(createRes.statusCode).toBe(201);
    const created = widgetTokenCreatedDtoSchema.parse(createRes.json());
    expect(created.rawToken.startsWith('nosw_')).toBe(true);
    expect(created.token.label).toBe('Widget Android Pixel');
    expect(created.token.lastUsedAt).toBeNull();

    // Stored hash is SHA-256 of rawToken, rawToken is never stored
    const stored = widgetRepo.getStoredTokens().find((t) => t.id === created.token.id);
    expect(stored).toBeDefined();
    expect(stored?.tokenHash).toBe(hashToken(created.rawToken));
    expect(stored?.tokenHash).not.toBe(created.rawToken);

    // List tokens as Thiago never exposes rawToken or tokenHash
    const listRes = await app.inject({
      method: 'GET',
      url: '/api/widget/tokens',
      headers: { cookie: thiago.cookie },
    });
    expect(listRes.statusCode).toBe(200);
    const listBody = listRes.json() as { tokens: Record<string, unknown>[] };
    expect(listBody.tokens).toHaveLength(1);
    expect(Object.keys(listBody.tokens[0]!).sort()).toEqual([
      'createdAt',
      'id',
      'label',
      'lastUsedAt',
    ]);
    expect(listRes.body).not.toContain(created.rawToken);
    expect(listRes.body).not.toContain(stored!.tokenHash);

    // Partner sees zero of Thiago's tokens
    const nathalyListRes = await app.inject({
      method: 'GET',
      url: '/api/widget/tokens',
      headers: { cookie: nathaly.cookie },
    });
    expect(nathalyListRes.statusCode).toBe(200);
    expect(
      (nathalyListRes.json() as { tokens: WidgetTokenDto[] }).tokens,
    ).toHaveLength(0);

    // Summary via Bearer token succeeds (no cookies)
    setNow('2026-12-28T19:00:00.000Z');
    const summaryRes = await app.inject({
      method: 'GET',
      url: '/api/widget/summary',
      headers: { authorization: `Bearer ${created.rawToken}` },
    });
    expect(summaryRes.statusCode).toBe(200);
    const summary = widgetSummaryDtoSchema.parse(summaryRes.json());
    expect(summary.coupleSubtitle).toBe('Desde 2024 construindo memórias');
    expect(summary.counters).toHaveLength(4);
    expect(summary.counters.map((c) => c.title)).toEqual([
      'Contador 1',
      'Contador 2',
      'Contador 3',
      'Contador 4',
    ]);
    expect(summary.latestMessage).toEqual({
      senderUsername: 'nathaly',
      senderDisplayName: 'Nathaly',
      preview: 'Te amo! Já estou saindo para o jantar ❤️',
      createdAt: '2026-12-28T17:45:00.000Z',
    });
    expect(summary.nextEvent).toEqual({
      id: nearestEvent.id,
      title: 'Jantar italiano',
      startsAt: '2026-12-29T23:00:00.000Z',
      endsAt: '2026-12-30T01:00:00.000Z',
      allDay: false,
      location: 'Osteria',
    });
    expect(summary.generatedAt).toBe('2026-12-28T19:00:00.000Z');

    // Ensure no secret/GPS/SAC fields exist anywhere in summary payload
    expect(Object.keys(summary).sort()).toEqual([
      'counters',
      'coupleSubtitle',
      'generatedAt',
      'latestMessage',
      'nextEvent',
    ]);
    const rawJson = summaryRes.body;
    expect(rawJson).not.toContain('"lat":');
    expect(rawJson).not.toContain('"lng":');
    expect(rawJson).not.toContain('"isSecret":');
    expect(rawJson).not.toContain('"rawTranscript":');
    expect(rawJson).not.toContain('"tokenHash":');

    // lastUsedAt updated after Bearer usage
    const listAfterUse = await app.inject({
      method: 'GET',
      url: '/api/widget/tokens',
      headers: { cookie: thiago.cookie },
    });
    const usedToken = widgetTokenDtoSchema.parse(
      (listAfterUse.json() as { tokens: unknown[] }).tokens[0],
    );
    expect(usedToken.lastUsedAt).toBe('2026-12-28T19:00:00.000Z');

    // Session cookie also works without Bearer token
    const cookieSummaryRes = await app.inject({
      method: 'GET',
      url: '/api/widget/summary',
      headers: { cookie: nathaly.cookie },
    });
    expect(cookieSummaryRes.statusCode).toBe(200);
    widgetSummaryDtoSchema.parse(cookieSummaryRes.json());

    // Partner cannot revoke Thiago's token -> 404, token stays valid
    const crossRevokeRes = await app.inject({
      method: 'DELETE',
      url: `/api/widget/tokens/${created.token.id}`,
      headers: { cookie: nathaly.cookie },
    });
    expect(crossRevokeRes.statusCode).toBe(404);

    const stillValidRes = await app.inject({
      method: 'GET',
      url: '/api/widget/summary',
      headers: { authorization: `Bearer ${created.rawToken}` },
    });
    expect(stillValidRes.statusCode).toBe(200);

    // Owner revokes token -> immediately returns 401 on summary and hidden from list
    const revokeRes = await app.inject({
      method: 'DELETE',
      url: `/api/widget/tokens/${created.token.id}`,
      headers: { cookie: thiago.cookie },
    });
    expect(revokeRes.statusCode).toBe(200);
    expect(revokeRes.json()).toEqual({ ok: true });

    const afterRevokeSummary = await app.inject({
      method: 'GET',
      url: '/api/widget/summary',
      headers: { authorization: `Bearer ${created.rawToken}` },
    });
    expect(afterRevokeSummary.statusCode).toBe(401);

    const afterRevokeList = await app.inject({
      method: 'GET',
      url: '/api/widget/tokens',
      headers: { cookie: thiago.cookie },
    });
    expect(
      (afterRevokeList.json() as { tokens: WidgetTokenDto[] }).tokens,
    ).toHaveLength(0);

    // Double revoke -> 404
    const doubleRevoke = await app.inject({
      method: 'DELETE',
      url: `/api/widget/tokens/${created.token.id}`,
      headers: { cookie: thiago.cookie },
    });
    expect(doubleRevoke.statusCode).toBe(404);

    await app.close();
  });

  it('truncates long chat messages cleanly by code point and handles photo-only preview fallback', async () => {
    const { app, chatService, login, setNow } = await setupWidgetApp();
    const thiago = await login('thiago', 'thiago-strong-password');

    // Empty state works cleanly
    const emptyRes = await app.inject({
      method: 'GET',
      url: '/api/widget/summary',
      headers: { cookie: thiago.cookie },
    });
    expect(emptyRes.statusCode).toBe(200);
    const emptySummary = widgetSummaryDtoSchema.parse(emptyRes.json());
    expect(emptySummary.coupleSubtitle).toBeNull();
    expect(emptySummary.counters).toEqual([]);
    expect(emptySummary.latestMessage).toBeNull();
    expect(emptySummary.nextEvent).toBeNull();

    // Very long unicode message truncates safely without splitting emoji surrogate pairs
    setNow('2026-12-28T18:10:00.000Z');
    const longMessage = '❤️'.repeat(150);
    await chatService.sendMessage(thiago.user, {
      body: longMessage,
      mediaIds: [],
    });

    const longRes = await app.inject({
      method: 'GET',
      url: '/api/widget/summary',
      headers: { cookie: thiago.cookie },
    });
    expect(longRes.statusCode).toBe(200);
    const longSummary = widgetSummaryDtoSchema.parse(longRes.json());
    expect(longSummary.latestMessage?.preview.endsWith('…')).toBe(true);
    expect(Array.from(longSummary.latestMessage?.preview ?? '').length).toBe(
      120,
    );

    await app.close();
  });

  it('formats photo-only chat message previews cleanly', async () => {
    const authRepo = createInMemoryAuthRepository();
    const authService = createAuthService(authRepo);
    await authService.seedCoupleUsers({
      thiago: 'thiago-strong-password',
      nathaly: 'nathaly-strong-password',
    });

    const mediaRepo = createInMemoryMediaRepository();
    const photo = await mediaRepo.createMedia({
      id: randomUUID(),
      ownerId: authRepo.getUsers()[0]!.id,
      visibilityScope: 'private_chat',
      storageKey: 'chat-photo-1.webp',
      mimeType: 'image/webp',
      width: 100,
      height: 100,
      sizeBytes: 123,
    });
    const chatService = createChatService(
      createInMemoryChatRepository({
        getUsers: () => authRepo.getUsers(),
        mediaRepo,
      }),
      { mediaRepo },
    );

    const thiago = authRepo.getUsers().find((u) => u.username === 'thiago')!;
    await chatService.sendMessage(
      {
        id: thiago.id,
        username: 'thiago',
        displayName: thiago.displayName,
      },
      { body: '', mediaIds: [photo.id] },
    );

    const preview = await chatService.getLatestMessagePreview();
    expect(preview).not.toBeNull();
    expect(preview?.senderUsername).toBe('thiago');
    expect(preview?.senderDisplayName).toBe('Thiago');
    expect(preview?.preview).toBe('Enviou uma foto');
  });
});
