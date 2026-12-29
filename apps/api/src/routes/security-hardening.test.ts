import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { GeminiIdeaSuggestionDto, SacTriageResponseDto } from '@nos/shared';
import { describe, expect, it, vi } from 'vitest';
import { buildApp } from '../app.js';
import { loadEnv, type AppEnv } from '../config/env.js';
import {
  createAuthService,
  SESSION_COOKIE_NAME,
} from '../services/auth.service.js';
import { createInMemoryAuthRepository } from '../services/auth.test-helpers.js';
import { createAvatarService } from '../services/avatar.service.js';
import { createInMemoryAvatarRepository } from '../services/avatar.test-helpers.js';
import { createCalendarService } from '../services/calendar.service.js';
import { createInMemoryCalendarRepository } from '../services/calendar.test-helpers.js';
import { createChatService } from '../services/chat.service.js';
import { createInMemoryChatRepository } from '../services/chat.test-helpers.js';
import type { GeminiService } from '../services/gemini.service.js';
import { createGoalsService } from '../services/goals.service.js';
import { createInMemoryGoalsRepository } from '../services/goals.test-helpers.js';
import { createGoogleCalendarClient } from '../services/google-calendar.client.js';
import { createIdeasService } from '../services/ideas.service.js';
import { createInMemoryIdeasRepository } from '../services/ideas.test-helpers.js';
import { createLocationService } from '../services/location.service.js';
import { createInMemoryLocationRepository } from '../services/location.test-helpers.js';
import { createMediaService } from '../services/media.service.js';
import { createInMemoryMediaRepository } from '../services/media.test-helpers.js';
import { createPostsService } from '../services/posts.service.js';
import { createInMemoryPostsRepository } from '../services/posts.test-helpers.js';
import { createPushService } from '../services/push.service.js';
import { createInMemoryPushRepository } from '../services/push.test-helpers.js';
import { createRealtimeHub } from '../services/realtime.hub.js';
import { createSacService } from '../services/sac.service.js';
import { createInMemorySacRepository } from '../services/sac.test-helpers.js';
import { createShowcaseService } from '../services/showcase.service.js';
import { createInMemoryShowcaseRepository } from '../services/showcase.test-helpers.js';
import { createTimelineService } from '../services/timeline.service.js';
import { createInMemoryTimelineRepository } from '../services/timeline.test-helpers.js';
import { createWidgetService } from '../services/widget.service.js';
import { createInMemoryWidgetRepository } from '../services/widget.test-helpers.js';

const EXPECTED_PT_BR_RATE_LIMIT_BODY = {
  statusCode: 429,
  error:
    'Muitas tentativas em sequência. Aguarde um instante e tente novamente.',
};

const EXPECTED_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https://*.basemaps.cartocdn.com; connect-src 'self' ws: wss: https://*.basemaps.cartocdn.com; worker-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'";

const EXPECTED_PERMISSIONS_POLICY =
  'camera=(), microphone=(), geolocation=(self)';

const EXPECTED_HSTS = 'max-age=31536000; includeSubDomains';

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

function createMockGeminiService(): GeminiService {
  const suggestion: GeminiIdeaSuggestionDto = {
    title: 'Jantar Secreto',
    notes: 'Sugestão de teste',
    neighborhood: 'Batel',
    budgetTier: '$$',
    tags: ['romântico'],
    url: 'https://exemplo.com/jantar',
    sources: [{ title: 'Fonte', url: 'https://exemplo.com/fonte' }],
  };
  const triage: SacTriageResponseDto = {
    reply: 'Protocolo registrado preliminarmente.',
    readyToConfirm: true,
    missingFields: [],
    draft: {
      category: 'pontualidade',
      severity: 'moderado',
      summary: 'Atraso teste',
      details: 'Detalhes privados SAC',
      expectedResolution: 'Avisar antes',
      incidentDate: '2026-12-27',
    },
  };

  return {
    isConfigured: vi.fn(() => true),
    generateFoodSuggestions: vi.fn(async () => ({
      suggestions: [suggestion],
      groundingSources: [{ title: 'Guia', url: 'https://exemplo.com/guia' }],
    })),
    generateDateSuggestions: vi.fn(async () => [suggestion]),
    generateGiftSuggestions: vi.fn(async () => [suggestion]),
    runSacTriageTurn: vi.fn(async () => triage),
    generateSacReplyDrafts: vi.fn(async () => ['Resposta 1', 'Resposta 2']),
  };
}

interface SetupFullAppOptions {
  nodeEnv?: 'development' | 'test' | 'production';
  rateLimit?: { max: number; timeWindow: string | number };
  likeRateLimit?: { max: number; timeWindow: string | number };
  pushRateLimit?: { max: number; timeWindow: string | number };
  owntracksRateLimit?: { max: number; timeWindow: string | number };
  ideasGenerateRateLimit?: { max: number; timeWindow: string | number };
  sacAiRateLimit?: { max: number; timeWindow: string | number };
}

async function setupFullApp(opts: SetupFullAppOptions = {}) {
  const uploadDir = await mkdtemp(path.join(os.tmpdir(), 'nos-sec-audit-'));
  const nodeEnv = opts.nodeEnv ?? 'test';
  const env: AppEnv = loadEnv({
    NODE_ENV: nodeEnv,
    APP_URL: 'https://nos.example',
    UPLOAD_DIR: uploadDir,
    DATABASE_URL: 'postgresql://nos:nos@localhost:5432/nos',
    SESSION_SECRET: 'test-session-secret-minimum-32-characters-long',
    ENCRYPTION_KEY: 'test-encryption-key-minimum-32-characters-long',
    OWNTRACKS_TOKEN_THIAGO: 'tok-thiago-secret',
    OWNTRACKS_TOKEN_NATHALY: 'tok-nathaly-secret',
  });

  const now = () => new Date('2026-12-28T18:00:00.000Z');
  const authRepo = createInMemoryAuthRepository();
  const authService = createAuthService(authRepo, { now });
  await authService.seedCoupleUsers({
    thiago: 'thiago-strong-password',
    nathaly: 'nathaly-strong-password',
  });

  const postsRepoRef: {
    current: ReturnType<typeof createInMemoryPostsRepository> | null;
  } = { current: null };
  const timelineRepoRef: {
    current: ReturnType<typeof createInMemoryTimelineRepository> | null;
  } = { current: null };
  const showcaseRepoRef: {
    current: ReturnType<typeof createInMemoryShowcaseRepository> | null;
  } = { current: null };

  const mediaRepo = createInMemoryMediaRepository({
    checkPublicLink: (mediaId, scope) => {
      if (scope === 'post') {
        return postsRepoRef.current?.isMediaPubliclyLinked(mediaId) ?? false;
      }
      if (scope === 'timeline') {
        return timelineRepoRef.current?.isMediaPubliclyLinked(mediaId) ?? false;
      }
      if (scope === 'public_cover') {
        return showcaseRepoRef.current?.isMediaPubliclyLinked(mediaId) ?? false;
      }
      return false;
    },
  });
  const mediaService = createMediaService(mediaRepo, { uploadDir });

  const postsRepo = createInMemoryPostsRepository({
    getUsers: () => authRepo.getUsers(),
    mediaRepo,
    now,
  });
  postsRepoRef.current = postsRepo;
  const postsService = createPostsService(postsRepo, mediaRepo);

  const timelineRepo = createInMemoryTimelineRepository({
    getUsers: () => authRepo.getUsers(),
    mediaRepo,
    now,
  });
  timelineRepoRef.current = timelineRepo;
  const timelineService = createTimelineService(timelineRepo, mediaRepo);

  const showcaseRepo = createInMemoryShowcaseRepository({ now });
  showcaseRepoRef.current = showcaseRepo;
  const showcaseService = createShowcaseService(showcaseRepo, {
    mediaRepo,
    postsService,
    timelineService,
  });

  const avatarRepo = createInMemoryAvatarRepository({
    getUsers: () => authRepo.getUsers(),
    now,
  });
  const avatarService = createAvatarService(avatarRepo, mediaRepo);

  const realtimeHub = createRealtimeHub();
  const pushService = createPushService(
    createInMemoryPushRepository({
      getUsers: () => authRepo.getUsers(),
      now,
    }),
    { env, realtimeHub },
  );

  const chatService = createChatService(
    createInMemoryChatRepository({
      getUsers: () => authRepo.getUsers(),
      mediaRepo,
      now,
    }),
    { mediaRepo, realtimeHub, pushService },
  );

  const locationService = createLocationService(
    createInMemoryLocationRepository({
      getUsers: () => authRepo.getUsers(),
      now,
    }),
    { env, realtimeHub, pushService },
  );

  const geminiService = createMockGeminiService();
  const ideasService = createIdeasService(
    createInMemoryIdeasRepository({
      getUsers: () => authRepo.getUsers(),
      now,
    }),
    {
      geminiService,
      getRegionCity: async () => 'Curitiba - PR',
    },
  );

  const sacService = createSacService(
    createInMemorySacRepository({
      getUsers: () => authRepo.getUsers(),
      now,
    }),
    {
      geminiService,
      pushService,
      now,
    },
  );

  const calendarService = createCalendarService(
    createInMemoryCalendarRepository({
      getUsers: () => authRepo.getUsers(),
      now,
    }),
    {
      env,
      googleClient: createGoogleCalendarClient(env),
      pushService,
      findAccessibleIdeaById: ideasService.findAccessibleIdeaById,
    },
  );

  const goalsService = createGoalsService(
    createInMemoryGoalsRepository({ timelineService, now }),
    { now },
  );

  const widgetService = createWidgetService(
    createInMemoryWidgetRepository({ now }),
    { showcaseService, chatService, calendarService },
  );

  const app = buildApp({
    env,
    authService,
    mediaService,
    postsService,
    timelineService,
    showcaseService,
    avatarService,
    realtimeHub,
    pushService,
    chatService,
    locationService,
    ideasService,
    sacService,
    calendarService,
    goalsService,
    widgetService,
    checkDb: async () => true,
    logger: false,
    rateLimit: opts.rateLimit,
    likeRateLimit: opts.likeRateLimit,
    pushRateLimit: opts.pushRateLimit,
    owntracksRateLimit: opts.owntracksRateLimit,
    ideasGenerateRateLimit: opts.ideasGenerateRateLimit,
    sacAiRateLimit: opts.sacAiRateLimit,
  });
  await app.ready();

  const login = async (username: 'thiago' | 'nathaly', password: string) => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username, password },
    });
    expect(res.statusCode).toBe(200);
    return cookiePair(res.headers['set-cookie']);
  };

  const cleanup = async () => {
    await app.close();
    await rm(uploadDir, { recursive: true, force: true });
  };

  return {
    app,
    uploadDir,
    authRepo,
    mediaRepo,
    postsService,
    timelineService,
    showcaseService,
    avatarService,
    chatService,
    locationService,
    ideasService,
    sacService,
    login,
    cleanup,
  };
}

describe('security hardening & privacy audit', () => {
  it.each(['test', 'development'] as const)(
    'emits CSP and hardening headers without HSTS when NODE_ENV=%s',
    async (nodeEnv) => {
      const ctx = await setupFullApp({ nodeEnv });
      try {
        const res = await ctx.app.inject({
          method: 'GET',
          url: '/api/health',
        });
        expect(res.statusCode).toBe(200);
        expect(res.headers['x-content-type-options']).toBe('nosniff');
        expect(res.headers['x-frame-options']).toBe('DENY');
        expect(res.headers['referrer-policy']).toBe(
          'strict-origin-when-cross-origin',
        );
        expect(res.headers['permissions-policy']).toBe(
          EXPECTED_PERMISSIONS_POLICY,
        );
        expect(res.headers['content-security-policy']).toBe(EXPECTED_CSP);
        expect(res.headers['strict-transport-security']).toBeUndefined();
      } finally {
        await ctx.cleanup();
      }
    },
  );

  it('emits HSTS alongside CSP and hardening headers when NODE_ENV=production', async () => {
    const ctx = await setupFullApp({ nodeEnv: 'production' });
    try {
      const res = await ctx.app.inject({
        method: 'GET',
        url: '/api/health',
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBe('DENY');
      expect(res.headers['referrer-policy']).toBe(
        'strict-origin-when-cross-origin',
      );
      expect(res.headers['permissions-policy']).toBe(
        EXPECTED_PERMISSIONS_POLICY,
      );
      expect(res.headers['content-security-policy']).toBe(EXPECTED_CSP);
      expect(res.headers['strict-transport-security']).toBe(EXPECTED_HSTS);
    } finally {
      await ctx.cleanup();
    }
  });

  it('returns uniform pt-BR 429 JSON error across all 6 rate-limited routes', async () => {
    const ctx = await setupFullApp({
      rateLimit: { max: 1, timeWindow: '1 minute' },
      likeRateLimit: { max: 1, timeWindow: '1 minute' },
      pushRateLimit: { max: 1, timeWindow: '1 minute' },
      owntracksRateLimit: { max: 1, timeWindow: '1 minute' },
      ideasGenerateRateLimit: { max: 1, timeWindow: '1 minute' },
      sacAiRateLimit: { max: 1, timeWindow: '1 minute' },
    });
    try {
      const thiagoCookie = await ctx.login('thiago', 'thiago-strong-password');
      const thiagoUser = (await ctx.authRepo.findUserByUsername('thiago'))!;
      const publicPost = await ctx.postsService.createPost(thiagoUser.id, {
        content: 'Post público de teste',
        mediaIds: [],
        isPublic: true,
      });

      // 1. /api/auth/login (limit already hit by login above on default IP)
      const login429 = await ctx.app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { username: 'thiago', password: 'wrong-password' },
      });
      expect(login429.statusCode).toBe(429);
      expect(login429.json()).toEqual(EXPECTED_PT_BR_RATE_LIMIT_BODY);
      expect(login429.headers['content-security-policy']).toBe(EXPECTED_CSP);

      // 2. /api/ideas/generate
      const ideaOk = await ctx.app.inject({
        method: 'POST',
        url: '/api/ideas/generate',
        headers: { cookie: thiagoCookie },
        payload: { category: 'date' },
      });
      expect(ideaOk.statusCode).toBe(200);
      const idea429 = await ctx.app.inject({
        method: 'POST',
        url: '/api/ideas/generate',
        headers: { cookie: thiagoCookie },
        payload: { category: 'date' },
      });
      expect(idea429.statusCode).toBe(429);
      expect(idea429.json()).toEqual(EXPECTED_PT_BR_RATE_LIMIT_BODY);

      // 3. /api/sac/triage
      const sacOk = await ctx.app.inject({
        method: 'POST',
        url: '/api/sac/triage',
        headers: { cookie: thiagoCookie },
        payload: { turns: [{ role: 'user', content: 'Teste' }] },
      });
      expect(sacOk.statusCode).toBe(200);
      const sac429 = await ctx.app.inject({
        method: 'POST',
        url: '/api/sac/triage',
        headers: { cookie: thiagoCookie },
        payload: { turns: [{ role: 'user', content: 'Segundo teste' }] },
      });
      expect(sac429.statusCode).toBe(429);
      expect(sac429.json()).toEqual(EXPECTED_PT_BR_RATE_LIMIT_BODY);

      // 4. /api/posts/:id/like
      const likeOk = await ctx.app.inject({
        method: 'POST',
        url: `/api/posts/${publicPost.id}/like`,
        headers: { cookie: thiagoCookie },
      });
      expect(likeOk.statusCode).toBe(200);
      const like429 = await ctx.app.inject({
        method: 'POST',
        url: `/api/posts/${publicPost.id}/like`,
        headers: { cookie: thiagoCookie },
      });
      expect(like429.statusCode).toBe(429);
      expect(like429.json()).toEqual(EXPECTED_PT_BR_RATE_LIMIT_BODY);

      // 5. /api/notifications/custom
      const pushOk = await ctx.app.inject({
        method: 'POST',
        url: '/api/notifications/custom',
        headers: { cookie: thiagoCookie },
        payload: { title: 'Oi', body: 'Primeiro aviso' },
      });
      expect(pushOk.statusCode).toBe(201);
      const push429 = await ctx.app.inject({
        method: 'POST',
        url: '/api/notifications/custom',
        headers: { cookie: thiagoCookie },
        payload: { title: 'Oi', body: 'Segundo aviso' },
      });
      expect(push429.statusCode).toBe(429);
      expect(push429.json()).toEqual(EXPECTED_PT_BR_RATE_LIMIT_BODY);

      // 6. /api/location/owntracks
      const locOk = await ctx.app.inject({
        method: 'POST',
        url: '/api/location/owntracks',
        headers: { authorization: 'Bearer tok-thiago-secret' },
        payload: { _type: 'lwt' },
      });
      expect(locOk.statusCode).toBe(200);
      const loc429 = await ctx.app.inject({
        method: 'POST',
        url: '/api/location/owntracks',
        headers: { authorization: 'Bearer tok-thiago-secret' },
        payload: { _type: 'lwt' },
      });
      expect(loc429.statusCode).toBe(429);
      expect(loc429.json()).toEqual(EXPECTED_PT_BR_RATE_LIMIT_BODY);
    } finally {
      await ctx.cleanup();
    }
  });

  it('rejects unauthenticated requests with 401 across all 14 private API route groups and private media scopes', async () => {
    const ctx = await setupFullApp();
    try {
      const thiagoUser = (await ctx.authRepo.findUserByUsername('thiago'))!;

      const privateRoutePaths = [
        '/api/auth/me',
        '/api/posts',
        '/api/timeline',
        '/api/counters',
        '/api/avatars/profiles',
        '/api/chat/messages',
        '/api/notifications/history',
        '/api/location/overview',
        '/api/ideas',
        '/api/sac/tickets',
        '/api/calendar/month?month=2026-12',
        '/api/goals',
        '/api/widget/tokens',
        '/api/widget/summary',
      ] as const;

      for (const url of privateRoutePaths) {
        const res = await ctx.app.inject({ method: 'GET', url });
        expect(res.statusCode, `Expected 401 for ${url}`).toBe(401);
        expect(res.headers['x-content-type-options']).toBe('nosniff');
        expect(res.headers['content-security-policy']).toBe(EXPECTED_CSP);
      }

      const privateScopes = [
        'private_avatar',
        'private_frame',
        'private_chat',
      ] as const;
      for (const scope of privateScopes) {
        const mediaId = randomUUID();
        const filename = `${mediaId}.webp`;
        await writeFile(path.join(ctx.uploadDir, filename), 'fake-webp-bytes');
        await ctx.mediaRepo.createMedia({
          id: mediaId,
          storagePath: filename,
          mimeType: 'image/webp',
          sizeBytes: 15,
          width: 100,
          height: 100,
          visibilityScope: scope,
          ownerUserId: thiagoUser.id,
        });

        const res = await ctx.app.inject({
          method: 'GET',
          url: `/api/media/${mediaId}`,
        });
        expect(
          res.statusCode,
          `Expected 401 for private media scope ${scope}`,
        ).toBe(401);
      }
    } finally {
      await ctx.cleanup();
    }
  });

  it('public showcase leaks zero private avatars, secret gifts, GPS coords, or SAC data', async () => {
    const ctx = await setupFullApp();
    try {
      const thiagoUser = (await ctx.authRepo.findUserByUsername('thiago'))!;

      // Seed public content that IS allowed
      await ctx.showcaseService.updateCoupleSettings({
        publicSubtitle: 'Nossa vitrine pública',
        regionCity: 'Curitiba - PR',
      });
      await ctx.showcaseService.createCounter({
        title: 'Dias juntos',
        mode: 'count_up',
        referenceDate: '2024-01-01',
        accentColor: 'pink',
        isPublic: true,
        sortOrder: 0,
      });
      await ctx.postsService.createPost(thiagoUser.id, {
        content: 'Momento público permitido',
        mediaIds: [],
        isPublic: true,
      });

      // Seed private / sensitive data across every module
      const avatarMediaId = randomUUID();
      await writeFile(
        path.join(ctx.uploadDir, `${avatarMediaId}.webp`),
        'private-avatar',
      );
      await ctx.mediaRepo.createMedia({
        id: avatarMediaId,
        storagePath: `${avatarMediaId}.webp`,
        mimeType: 'image/webp',
        sizeBytes: 14,
        width: 100,
        height: 100,
        visibilityScope: 'private_avatar',
        ownerUserId: thiagoUser.id,
      });
      await ctx.avatarService.updatePartnerAvatar('thiago', {
        avatarMediaId,
      });
      await ctx.postsService.createPost(thiagoUser.id, {
        content: 'SENTINEL_PRIVATE_POST',
        mediaIds: [],
        isPublic: false,
      });
      await ctx.timelineService.createTimelineItem(thiagoUser.id, {
        title: 'SENTINEL_PRIVATE_TIMELINE',
        description: 'segredo',
        eventDate: '2026-05-01',
        locationName: 'Lugar privado',
        lat: -25.4284,
        lng: -49.2733,
        mediaIds: [],
        isPublic: false,
      });
      await ctx.showcaseService.createCounter({
        title: 'SENTINEL_PRIVATE_COUNTER',
        mode: 'count_up',
        referenceDate: '2025-01-01',
        accentColor: 'blue',
        isPublic: false,
        sortOrder: 1,
      });
      await ctx.chatService.sendMessage(
        { id: thiagoUser.id, username: 'thiago', displayName: 'Thiago' },
        { body: 'SENTINEL_PRIVATE_CHAT', mediaIds: [] },
      );
      await ctx.locationService.ingestOwntracksPayload('thiago', {
        _type: 'location',
        lat: -25.441234,
        lon: -49.276543,
        batt: 88,
        tst: Math.floor(Date.parse('2026-12-28T18:00:00.000Z') / 1000),
      });
      const secretGift = await ctx.ideasService.createIdea(
        { id: thiagoUser.id, username: 'thiago', displayName: 'Thiago' },
        {
          category: 'gift',
          title: 'SENTINEL_SECRET_GIFT',
          targetUsername: 'nathaly',
          isSecret: true,
          budgetTier: '$$$',
          notes: 'surpresa secreta',
          tags: [],
        },
      );
      const sacTicket = await ctx.sacService.createTicket(
        { id: thiagoUser.id, username: 'thiago', displayName: 'Thiago' },
        {
          category: 'pontualidade',
          severity: 'moderado',
          summary: 'SENTINEL_SAC_SUMMARY',
          details: 'SENTINEL_SAC_DETAILS',
          expectedResolution: 'avisar antes',
          incidentDate: '2026-12-27',
          rawTranscript: [
            { role: 'user', content: 'SENTINEL_SAC_TRANSCRIPT' },
          ],
        },
      );
      expect(secretGift.isSecret).toBe(true);
      expect(sacTicket.ticket.summary).toBe('SENTINEL_SAC_SUMMARY');

      const res = await ctx.app.inject({
        method: 'GET',
        url: '/api/public/showcase',
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-security-policy']).toBe(EXPECTED_CSP);
      const body = res.json<Record<string, unknown>>();
      const serialized = JSON.stringify(body);

      expect(Object.keys(body).sort()).toEqual([
        'counters',
        'posts',
        'publicCoverUrl',
        'publicSubtitle',
        'timeline',
      ]);
      expect(serialized).toContain('Momento público permitido');
      expect(serialized).toContain('Dias juntos');
      expect(serialized).not.toContain(avatarMediaId);
      expect(serialized).not.toContain('SENTINEL_PRIVATE_POST');
      expect(serialized).not.toContain('SENTINEL_PRIVATE_TIMELINE');
      expect(serialized).not.toContain('SENTINEL_PRIVATE_COUNTER');
      expect(serialized).not.toContain('SENTINEL_PRIVATE_CHAT');
      expect(serialized).not.toContain('SENTINEL_SECRET_GIFT');
      expect(serialized).not.toContain('SENTINEL_SAC_SUMMARY');
      expect(serialized).not.toContain('SENTINEL_SAC_DETAILS');
      expect(serialized).not.toContain('SENTINEL_SAC_TRANSCRIPT');
      expect(serialized).not.toContain('-25.441234');
      expect(serialized).not.toContain('-49.276543');
      expect(serialized).not.toContain('-25.4284');
      expect(serialized).not.toContain('-49.2733');
      expect(serialized).not.toContain('Curitiba - PR');
    } finally {
      await ctx.cleanup();
    }
  });
});
