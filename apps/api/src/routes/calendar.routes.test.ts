import { randomUUID } from 'node:crypto';
import {
  widgetSummaryDtoSchema,
  type CalendarMonthResponseDto,
  type CoupleEventDto,
  type GoogleCalendarListItem,
  type GoogleCalendarStatusDto,
} from '@nos/shared';
import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { loadEnv } from '../config/env.js';
import { decryptSecret } from '../lib/crypto.js';
import { authPlugin } from '../plugins/auth.plugin.js';
import {
  createAuthService,
  SESSION_COOKIE_NAME,
} from '../services/auth.service.js';
import { createInMemoryAuthRepository } from '../services/auth.test-helpers.js';
import { createCalendarService } from '../services/calendar.service.js';
import { createInMemoryCalendarRepository } from '../services/calendar.test-helpers.js';
import {
  createGoogleCalendarClient,
  toGoogleEventRequestBody,
  type GoogleCalendarClient,
} from '../services/google-calendar.client.js';
import type { PushService } from '../services/push.service.js';
import { authRoutes } from './auth.routes.js';
import { calendarRoutes } from './calendar.routes.js';

function getSetCookies(header: string | string[] | undefined): string[] {
  if (!header) return [];
  return Array.isArray(header) ? header : [header];
}

function cookiePair(setCookie: string): string {
  return setCookie.split(';')[0] ?? setCookie;
}

function createMockPushService(): Pick<PushService, 'notifyPartner'> & {
  notifyPartner: ReturnType<typeof vi.fn<PushService['notifyPartner']>>;
} {
  return {
    notifyPartner: vi.fn<PushService['notifyPartner']>(async (input) => ({
      id: randomUUID(),
      senderId: input.senderId,
      senderUsername: 'thiago',
      senderDisplayName: 'Thiago',
      recipientId: input.recipientId,
      recipientUsername: 'nathaly',
      recipientDisplayName: 'Nathaly',
      title: input.title,
      body: input.body,
      category: input.category,
      deepLink: input.deepLink,
      createdAt: '2026-12-28T22:00:00.000Z',
    })),
  };
}

function createFakeGoogleCalendarClient(
  env: ReturnType<typeof loadEnv>,
  overrides: Partial<GoogleCalendarClient> = {},
): GoogleCalendarClient {
  const realClient = createGoogleCalendarClient(env);

  const calendarsByToken = new Map<string, GoogleCalendarListItem[]>([
    [
      'rt-thiago-plain',
      [
        {
          id: 'primary',
          summary: 'Thiago Pessoal',
          primary: true,
          accessRole: 'owner',
        },
        {
          id: 'thiago-work@group.calendar.google.com',
          summary: 'Trabalho',
          primary: false,
          accessRole: 'writer',
        },
      ],
    ],
    [
      'rt-nathaly-plain',
      [
        {
          id: 'primary',
          summary: 'Nathaly Pessoal',
          primary: true,
          accessRole: 'owner',
        },
      ],
    ],
  ]);

  let eventCounter = 1;
  return {
    isConfigured: vi.fn(() => realClient.isConfigured()),
    createSignedOAuthState: (userId, nowMs) =>
      realClient.createSignedOAuthState(userId, nowMs),
    verifySignedOAuthState: (state, expectedUserId, nowMs) =>
      realClient.verifySignedOAuthState(state, expectedUserId, nowMs),
    buildAuthUrl: vi.fn((state) => realClient.buildAuthUrl(state)),
    exchangeCode: vi.fn(async (code: string) => {
      if (code === 'code-thiago') {
        return { refreshToken: 'rt-thiago-plain', email: 'thiago@gmail.com' };
      }
      if (code === 'code-nathaly') {
        return {
          refreshToken: 'rt-nathaly-plain',
          email: 'nathaly@gmail.com',
        };
      }
      if (code === 'code-no-refresh') {
        return { refreshToken: '', email: 'thiago@gmail.com' };
      }
      throw new Error('Invalid auth code');
    }),
    listCalendars: vi.fn(
      async (refreshToken: string) => calendarsByToken.get(refreshToken) ?? [],
    ),
    queryFreeBusy: vi.fn(async () => []),
    listEvents: vi.fn(async () => []),
    createEvent: vi.fn(async () => `g-evt-${eventCounter++}`),
    updateEvent: vi.fn(async () => undefined),
    deleteEvent: vi.fn(async () => undefined),
    ...overrides,
  };
}

async function setupCalendarTestApp(
  options: {
    configured?: boolean;
    googleOverrides?: Partial<GoogleCalendarClient>;
    pushService?: ReturnType<typeof createMockPushService>;
    findAccessibleIdeaById?: (
      id: string,
      viewerUserId: string,
    ) => Promise<{ id: string; isSecret?: boolean } | null>;
    listCounters?: () => Promise<
      Array<{
        id: string;
        title: string;
        mode: 'count_up' | 'since_reset' | 'countdown';
        referenceDate: string;
        accentColor: 'pink' | 'blue' | 'green';
        showInCalendar: boolean;
      }>
    >;
    now?: () => Date;
  } = {},
) {
  const configured = options.configured ?? true;
  const env = loadEnv({
    NODE_ENV: 'test',
    APP_URL: 'https://nos.example',
    SESSION_SECRET: 'test-session-secret-with-at-least-32-chars',
    ENCRYPTION_KEY: 'test-encryption-key-with-at-least-32-chars',
    GOOGLE_CLIENT_ID: configured ? 'google-client-id-test' : undefined,
    GOOGLE_CLIENT_SECRET: configured ? 'google-client-secret-test' : undefined,
    GOOGLE_REDIRECT_URI: configured
      ? 'https://nos.example/api/calendar/google/callback'
      : undefined,
  });

  const authRepo = createInMemoryAuthRepository();
  const authService = createAuthService(authRepo);
  await authService.seedCoupleUsers({
    thiago: 'thiago-strong-password',
    nathaly: 'nathaly-strong-password',
  });

  const currentNow = options.now ?? (() => new Date('2026-12-10T15:00:00.000Z'));
  const googleClient = createFakeGoogleCalendarClient(
    env,
    options.googleOverrides,
  );
  const pushService = options.pushService ?? createMockPushService();
  const calendarRepo = createInMemoryCalendarRepository({
    getUsers: () => authRepo.getUsers(),
    now: currentNow,
  });

  const calendarService = createCalendarService(calendarRepo, {
    env,
    googleClient,
    pushService,
    findAccessibleIdeaById: options.findAccessibleIdeaById,
    listCounters: options.listCounters,
    now: currentNow,
  });

  const app = Fastify({ logger: false });
  await app.register(authPlugin, { env, authService });
  await app.register(authRoutes, { env, authService });
  await app.register(calendarRoutes, { calendarService });
  await app.ready();

  const login = async (username: 'thiago' | 'nathaly', password: string) => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username, password },
    });
    const setCookie = getSetCookies(res.headers['set-cookie']).find((header) =>
      header.startsWith(`${SESSION_COOKIE_NAME}=`),
    );
    if (!setCookie) {
      throw new Error(`Missing session cookie for ${username}`);
    }
    return cookiePair(setCookie);
  };

  const getUserId = (username: 'thiago' | 'nathaly') => {
    const user = authRepo.getUsers().find((u) => u.username === username);
    if (!user) throw new Error(`User ${username} missing`);
    return user.id;
  };

  const connectGoogle = async (
    username: 'thiago' | 'nathaly',
    cookie: string,
    code: string,
  ) => {
    const authRes = await app.inject({
      method: 'GET',
      url: '/api/calendar/google/auth-url',
      headers: { cookie },
    });
    expect(authRes.statusCode).toBe(200);
    const { url } = authRes.json<{ url: string }>();
    const state = new URL(url).searchParams.get('state');
    expect(state).toBeTruthy();

    const cbRes = await app.inject({
      method: 'GET',
      url: `/api/calendar/google/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state!)}`,
      headers: { cookie },
    });
    expect(cbRes.statusCode).toBe(302);
    expect(cbRes.headers.location).toBe('/app/hub/agenda?google=connected');
    return getUserId(username);
  };

  return {
    app,
    env,
    login,
    getUserId,
    connectGoogle,
    calendarRepo,
    calendarService,
    googleClient,
    pushService,
  };
}

describe('calendar routes', () => {
  it('returns 401 for all /api/calendar/* endpoints when unauthenticated', async () => {
    const { app } = await setupCalendarTestApp();
    const id = randomUUID();
    const requests = [
      { method: 'GET' as const, url: '/api/calendar/google/auth-url' },
      {
        method: 'GET' as const,
        url: '/api/calendar/google/callback?code=abc&state=xyz',
      },
      { method: 'DELETE' as const, url: '/api/calendar/google' },
      { method: 'GET' as const, url: '/api/calendar/google/status' },
      {
        method: 'PATCH' as const,
        url: '/api/calendar/google/preferences',
        payload: { targetCalendarId: 'primary', freebusyCalendarIds: ['primary'] },
      },
      {
        method: 'PATCH' as const,
        url: '/api/calendar/windows',
        payload: {
          weekdayFreeStart: '18:00',
          weekdayFreeEnd: '23:00',
          weekendFreeStart: '09:00',
          weekendFreeEnd: '23:00',
        },
      },
      { method: 'GET' as const, url: '/api/calendar/month?month=2026-12' },
      {
        method: 'PUT' as const,
        url: '/api/calendar/manual-busy/2026-12-20',
        payload: { note: 'Plantão' },
      },
      { method: 'DELETE' as const, url: '/api/calendar/manual-busy/2026-12-20' },
      {
        method: 'POST' as const,
        url: '/api/calendar/events',
        payload: {
          title: 'Jantar',
          startsAt: '2026-12-20T22:00:00.000Z',
          endsAt: '2026-12-21T00:00:00.000Z',
          allDay: false,
        },
      },
      {
        method: 'PATCH' as const,
        url: `/api/calendar/events/${id}`,
        payload: { title: 'Outro' },
      },
      { method: 'DELETE' as const, url: `/api/calendar/events/${id}` },
    ];

    for (const req of requests) {
      const res = await app.inject(req);
      expect(res.statusCode, `${req.method} ${req.url}`).toBe(401);
    }
    await app.close();
  });

  it('returns 503 on auth-url when Google OAuth env is unconfigured', async () => {
    const { app, login } = await setupCalendarTestApp({ configured: false });
    const thiagoCookie = await login('thiago', 'thiago-strong-password');

    const res = await app.inject({
      method: 'GET',
      url: '/api/calendar/google/auth-url',
      headers: { cookie: thiagoCookie },
    });
    expect(res.statusCode).toBe(503);

    const statusRes = await app.inject({
      method: 'GET',
      url: '/api/calendar/google/status',
      headers: { cookie: thiagoCookie },
    });
    expect(statusRes.statusCode).toBe(200);
    expect(statusRes.json<GoogleCalendarStatusDto>().configured).toBe(false);
    await app.close();
  });

  it('enforces HMAC-signed OAuth state CSRF checks and encrypts refresh tokens with AES-256-GCM', async () => {
    let clockMs = Date.parse('2026-12-10T15:00:00.000Z');
    const { app, env, login, getUserId, calendarRepo, googleClient } =
      await setupCalendarTestApp({
        now: () => new Date(clockMs),
      });

    const thiagoCookie = await login('thiago', 'thiago-strong-password');
    const nathalyCookie = await login('nathaly', 'nathaly-strong-password');
    const thiagoId = getUserId('thiago');
    const nathalyId = getUserId('nathaly');

    const authRes = await app.inject({
      method: 'GET',
      url: '/api/calendar/google/auth-url',
      headers: { cookie: thiagoCookie },
    });
    expect(authRes.statusCode).toBe(200);
    const { url } = authRes.json<{ url: string }>();
    const parsedUrl = new URL(url);
    expect(parsedUrl.searchParams.get('access_type')).toBe('offline');
    expect(parsedUrl.searchParams.get('prompt')).toBe('consent');
    const scopeParam = parsedUrl.searchParams.get('scope') ?? '';
    expect(scopeParam).toContain(
      'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
    );
    expect(scopeParam).toContain(
      'https://www.googleapis.com/auth/calendar.freebusy',
    );
    expect(scopeParam).toContain(
      'https://www.googleapis.com/auth/calendar.events',
    );
    expect(scopeParam).toContain(
      'https://www.googleapis.com/auth/userinfo.email',
    );

    const validState = parsedUrl.searchParams.get('state')!;
    expect(validState).toBeTruthy();

    // 1. Tampered signature (last char non-canonical bit AND middle char) -> 400, nothing stored
    const [payloadB64, sigB64] = validState.split('.');
    const tamperedState = `${payloadB64}.${sigB64!.slice(0, -1)}${sigB64!.endsWith('A') ? 'B' : 'A'}`;
    const tamperedRes = await app.inject({
      method: 'GET',
      url: `/api/calendar/google/callback?code=code-thiago&state=${encodeURIComponent(tamperedState)}`,
      headers: { cookie: thiagoCookie },
    });
    expect([400, 403]).toContain(tamperedRes.statusCode);
    expect(await calendarRepo.findGoogleIntegrationByUserId(thiagoId)).toBeNull();

    const midTampered = `${payloadB64}.${sigB64![0] === 'A' ? 'B' : 'A'}${sigB64!.slice(1)}`;
    const midTamperedRes = await app.inject({
      method: 'GET',
      url: `/api/calendar/google/callback?code=code-thiago&state=${encodeURIComponent(midTampered)}`,
      headers: { cookie: thiagoCookie },
    });
    expect([400, 403]).toContain(midTamperedRes.statusCode);
    expect(await calendarRepo.findGoogleIntegrationByUserId(thiagoId)).toBeNull();

    // 2. Valid state for Thiago replayed by Nathaly -> 403, nothing stored
    const wrongUserRes = await app.inject({
      method: 'GET',
      url: `/api/calendar/google/callback?code=code-nathaly&state=${encodeURIComponent(validState)}`,
      headers: { cookie: nathalyCookie },
    });
    expect([400, 403]).toContain(wrongUserRes.statusCode);
    expect(
      await calendarRepo.findGoogleIntegrationByUserId(nathalyId),
    ).toBeNull();

    // 3. Expired state (>10 minutes) -> 400, nothing stored
    clockMs += 10 * 60 * 1000 + 1_000;
    const expiredRes = await app.inject({
      method: 'GET',
      url: `/api/calendar/google/callback?code=code-thiago&state=${encodeURIComponent(validState)}`,
      headers: { cookie: thiagoCookie },
    });
    expect([400, 403]).toContain(expiredRes.statusCode);
    expect(await calendarRepo.findGoogleIntegrationByUserId(thiagoId)).toBeNull();

    // 4. First-time consent omitting refresh_token redirects to ?google=error without storing
    const freshNoRefreshState = googleClient.createSignedOAuthState(
      thiagoId,
      clockMs,
    );
    const noRefreshRes = await app.inject({
      method: 'GET',
      url: `/api/calendar/google/callback?code=code-no-refresh&state=${encodeURIComponent(freshNoRefreshState)}`,
      headers: { cookie: thiagoCookie },
    });
    expect(noRefreshRes.statusCode).toBe(302);
    expect(noRefreshRes.headers.location).toBe('/app/hub/agenda?google=error');
    expect(await calendarRepo.findGoogleIntegrationByUserId(thiagoId)).toBeNull();

    // 5. Valid fresh callback encrypts refresh token with gcm$... and redirects connected
    const freshState = googleClient.createSignedOAuthState(thiagoId, clockMs);
    const okRes = await app.inject({
      method: 'GET',
      url: `/api/calendar/google/callback?code=code-thiago&state=${encodeURIComponent(freshState)}`,
      headers: { cookie: thiagoCookie },
    });
    expect(okRes.statusCode).toBe(302);
    expect(okRes.headers.location).toBe('/app/hub/agenda?google=connected');

    const stored = await calendarRepo.findGoogleIntegrationByUserId(thiagoId);
    expect(stored).not.toBeNull();
    expect(stored!.encryptedRefreshToken.startsWith('gcm$')).toBe(true);
    expect(stored!.encryptedRefreshToken).not.toBe('rt-thiago-plain');
    expect(
      decryptSecret(stored!.encryptedRefreshToken, env.ENCRYPTION_KEY),
    ).toBe('rt-thiago-plain');

    // 6. Re-consent omitting refresh_token preserves existing encrypted token
    const reconState = googleClient.createSignedOAuthState(thiagoId, clockMs);
    const reconRes = await app.inject({
      method: 'GET',
      url: `/api/calendar/google/callback?code=code-no-refresh&state=${encodeURIComponent(reconState)}`,
      headers: { cookie: thiagoCookie },
    });
    expect(reconRes.statusCode).toBe(302);
    expect(reconRes.headers.location).toBe('/app/hub/agenda?google=connected');
    const afterRecon =
      await calendarRepo.findGoogleIntegrationByUserId(thiagoId);
    expect(afterRecon!.encryptedRefreshToken).toBe(
      stored!.encryptedRefreshToken,
    );

    // 7. Status DTO NEVER exposes refresh tokens
    const statusRes = await app.inject({
      method: 'GET',
      url: '/api/calendar/google/status',
      headers: { cookie: thiagoCookie },
    });
    expect(statusRes.statusCode).toBe(200);
    const rawStatus = statusRes.body;
    expect(rawStatus).not.toContain('rt-thiago-plain');
    expect(rawStatus).not.toContain('gcm$');
    expect(rawStatus).not.toContain('refreshToken');
    const status = statusRes.json<GoogleCalendarStatusDto>();
    expect(status.configured).toBe(true);
    expect(status.calendars).toHaveLength(2);
    expect(status.calendarsError).toBe(false);
    expect(
      status.partners.find((p) => p.username === 'thiago'),
    ).toEqual({
      username: 'thiago',
      connected: true,
      email: 'thiago@gmail.com',
    });
    expect(
      status.partners.find((p) => p.username === 'nathaly'),
    ).toEqual({
      username: 'nathaly',
      connected: false,
      email: null,
    });

    await app.close();
  });

  it('works gracefully with 0 Google accounts connected using manual_busy_days and couple_events', async () => {
    const { app, login } = await setupCalendarTestApp({ configured: false });
    const thiagoCookie = await login('thiago', 'thiago-strong-password');

    const busyRes = await app.inject({
      method: 'PUT',
      url: '/api/calendar/manual-busy/2026-12-15',
      headers: { cookie: thiagoCookie },
      payload: { note: 'Plantão' },
    });
    expect(busyRes.statusCode).toBe(200);

    const invalidDateRes = await app.inject({
      method: 'PUT',
      url: '/api/calendar/manual-busy/2026-02-31',
      headers: { cookie: thiagoCookie },
      payload: {},
    });
    expect(invalidDateRes.statusCode).toBe(400);

    const eventRes = await app.inject({
      method: 'POST',
      url: '/api/calendar/events',
      headers: { cookie: thiagoCookie },
      payload: {
        title: 'Cinema juntos',
        location: 'Shopping',
        startsAt: '2026-12-18T22:00:00.000Z', // 19:00 BRT
        endsAt: '2026-12-19T00:00:00.000Z', // 21:00 BRT
        allDay: false,
      },
    });
    expect(eventRes.statusCode).toBe(201);
    expect(eventRes.json<{ syncWarnings: string[] }>().syncWarnings).toEqual(
      [],
    );

    // All-day event using exclusive midnight end must only occupy 2026-12-24
    const allDayRes = await app.inject({
      method: 'POST',
      url: '/api/calendar/events',
      headers: { cookie: thiagoCookie },
      payload: {
        title: 'Véspera de Natal',
        startsAt: '2026-12-24T00:00:00.000Z',
        endsAt: '2026-12-25T00:00:00.000Z',
        allDay: true,
      },
    });
    expect(allDayRes.statusCode).toBe(201);

    const monthRes = await app.inject({
      method: 'GET',
      url: '/api/calendar/month?month=2026-12&tz=Invalid/Timezone',
      headers: { cookie: thiagoCookie },
    });
    expect(monthRes.statusCode).toBe(200);
    const month = monthRes.json<CalendarMonthResponseDto>();
    expect(month.timezone).toBe('America/Sao_Paulo');
    expect(month.googleWarnings).toEqual([]);
    expect(month.days).toHaveLength(31);

    const day14 = month.days.find((d) => d.date === '2026-12-14')!;
    const day15 = month.days.find((d) => d.date === '2026-12-15')!;
    const day18 = month.days.find((d) => d.date === '2026-12-18')!;
    const day24 = month.days.find((d) => d.date === '2026-12-24')!;
    const day25 = month.days.find((d) => d.date === '2026-12-25')!;
    expect(day14.kind).toBe('free_all_day');
    expect(day14.freeWindows).toEqual([{ start: '00:00', end: '24:00' }]);
    expect(day15.kind).toBe('busy');
    expect(day15.manualBusyBy).toEqual(['thiago']);
    expect(day15.freeWindows).toEqual([]);
    expect(day18.kind).toBe('couple_event');
    expect(day18.events[0]?.title).toBe('Cinema juntos');
    expect(day24.kind).toBe('couple_event');
    expect(day24.events[0]?.title).toBe('Véspera de Natal');
    expect(day25.kind).toBe('free_all_day');

    // Remove manual busy day -> day15 becomes free_all_day again
    const delBusy = await app.inject({
      method: 'DELETE',
      url: '/api/calendar/manual-busy/2026-12-15',
      headers: { cookie: thiagoCookie },
    });
    expect(delBusy.statusCode).toBe(200);

    const monthRes2 = await app.inject({
      method: 'GET',
      url: '/api/calendar/month?month=2026-12',
      headers: { cookie: thiagoCookie },
    });
    const day15After = monthRes2
      .json<CalendarMonthResponseDto>()
      .days.find((d) => d.date === '2026-12-15')!;
    expect(day15After.kind).toBe('free_all_day');
    expect(day15After.manualBusyBy).toEqual([]);

    await app.close();
  });

  it('classifies freeBusy days in America/Sao_Paulo without leaking titles, caches 5 min, and honors refresh=1', async () => {
    let clockMs = Date.parse('2026-12-10T15:00:00.000Z');
    const queryFreeBusy = vi.fn(async (refreshToken: string) => {
      if (refreshToken === 'rt-thiago-plain') {
        return [
          // 2026-12-10 09:00-17:00 BRT (12:00Z-20:00Z): weekday window 18:00-23:00 stays free
          {
            start: '2026-12-10T12:00:00.000Z',
            end: '2026-12-10T20:00:00.000Z',
          },
          // 2026-12-11 19:00-20:00 BRT (22:00Z-23:00Z): overlaps weekday window 18:00-23:00 -> busy
          {
            start: '2026-12-11T22:00:00.000Z',
            end: '2026-12-11T23:00:00.000Z',
          },
        ];
      }
      return [
        // Nathaly busy 2026-12-11 18:00-19:00 BRT
        {
          start: '2026-12-11T21:00:00.000Z',
          end: '2026-12-11T22:00:00.000Z',
        },
      ];
    });

    const { app, login, connectGoogle } = await setupCalendarTestApp({
      googleOverrides: { queryFreeBusy },
      now: () => new Date(clockMs),
    });

    const thiagoCookie = await login('thiago', 'thiago-strong-password');
    const nathalyCookie = await login('nathaly', 'nathaly-strong-password');
    await connectGoogle('thiago', thiagoCookie, 'code-thiago');
    await connectGoogle('nathaly', nathalyCookie, 'code-nathaly');

    // Create a couple event on 2026-12-12
    await app.inject({
      method: 'POST',
      url: '/api/calendar/events',
      headers: { cookie: thiagoCookie },
      payload: {
        title: 'Passeio no parque',
        startsAt: '2026-12-12T14:00:00.000Z',
        endsAt: '2026-12-12T17:00:00.000Z',
        allDay: false,
      },
    });

    const res1 = await app.inject({
      method: 'GET',
      url: '/api/calendar/month?month=2026-12&tz=America/Sao_Paulo',
      headers: { cookie: thiagoCookie },
    });
    expect(res1.statusCode).toBe(200);
    expect(queryFreeBusy).toHaveBeenCalledTimes(2);
    const body1 = res1.body;
    expect(body1).not.toContain('Thiago Pessoal');
    expect(body1).not.toContain('Trabalho');

    const month = res1.json<CalendarMonthResponseDto>();
    const day09 = month.days.find((d) => d.date === '2026-12-09')!;
    const day10 = month.days.find((d) => d.date === '2026-12-10')!;
    const day11 = month.days.find((d) => d.date === '2026-12-11')!;
    const day12 = month.days.find((d) => d.date === '2026-12-12')!;
    expect(day09.kind).toBe('free_all_day');
    expect(day10.kind).toBe('free_couple_window');
    expect(day10.freeWindows).toEqual([
      { start: '00:00', end: '09:00' },
      { start: '17:00', end: '24:00' },
    ]);
    expect(day11.kind).toBe('busy');
    expect(day11.freeWindows).toEqual([
      { start: '00:00', end: '18:00' },
      { start: '20:00', end: '24:00' },
    ]);
    expect(day12.kind).toBe('couple_event');

    // Second request within 5 min hits cache
    clockMs += 2 * 60 * 1000;
    const res2 = await app.inject({
      method: 'GET',
      url: '/api/calendar/month?month=2026-12&tz=America/Sao_Paulo',
      headers: { cookie: thiagoCookie },
    });
    expect(res2.statusCode).toBe(200);
    expect(queryFreeBusy).toHaveBeenCalledTimes(2);

    // refresh=1 bypasses cache
    const res3 = await app.inject({
      method: 'GET',
      url: '/api/calendar/month?month=2026-12&tz=America/Sao_Paulo&refresh=1',
      headers: { cookie: thiagoCookie },
    });
    expect(res3.statusCode).toBe(200);
    expect(queryFreeBusy).toHaveBeenCalledTimes(4);

    // After 5 min TTL expires, cache refetches automatically
    clockMs += 5 * 60 * 1000 + 1_000;
    const resExpired = await app.inject({
      method: 'GET',
      url: '/api/calendar/month?month=2026-12&tz=America/Sao_Paulo',
      headers: { cookie: thiagoCookie },
    });
    expect(resExpired.statusCode).toBe(200);
    expect(queryFreeBusy).toHaveBeenCalledTimes(6);

    // Tightening weekday window to 20:00-23:00 turns 2026-12-11 into free_couple_window
    const winRes = await app.inject({
      method: 'PATCH',
      url: '/api/calendar/windows',
      headers: { cookie: thiagoCookie },
      payload: {
        weekdayFreeStart: '20:00',
        weekdayFreeEnd: '23:00',
        weekendFreeStart: '09:00',
        weekendFreeEnd: '23:00',
      },
    });
    expect(winRes.statusCode).toBe(200);
    const res4 = await app.inject({
      method: 'GET',
      url: '/api/calendar/month?month=2026-12&tz=America/Sao_Paulo',
      headers: { cookie: thiagoCookie },
    });
    const day11Rewin = res4
      .json<CalendarMonthResponseDto>()
      .days.find((d) => d.date === '2026-12-11')!;
    expect(day11Rewin.kind).toBe('free_couple_window');

    // Updating Google preferences invalidates only Thiago's cache
    const prefRes = await app.inject({
      method: 'PATCH',
      url: '/api/calendar/google/preferences',
      headers: { cookie: thiagoCookie },
      payload: {
        targetCalendarId: 'thiago-work@group.calendar.google.com',
        freebusyCalendarIds: [
          'primary',
          'thiago-work@group.calendar.google.com',
        ],
      },
    });
    expect(prefRes.statusCode).toBe(200);
    await app.inject({
      method: 'GET',
      url: '/api/calendar/month?month=2026-12&tz=America/Sao_Paulo',
      headers: { cookie: thiagoCookie },
    });
    expect(queryFreeBusy).toHaveBeenCalledTimes(7);

    // Disconnect invalidates cache and drops partner connection
    const discRes = await app.inject({
      method: 'DELETE',
      url: '/api/calendar/google',
      headers: { cookie: thiagoCookie },
    });
    expect(discRes.statusCode).toBe(200);
    const statusAfter = await app.inject({
      method: 'GET',
      url: '/api/calendar/google/status',
      headers: { cookie: thiagoCookie },
    });
    expect(
      statusAfter
        .json<GoogleCalendarStatusDto>()
        .partners.find((p) => p.username === 'thiago')?.connected,
    ).toBe(false);

    await app.close();
  });

  it('surfaces non-fatal googleWarnings when one partner freeBusy call fails', async () => {
    const queryFreeBusy = vi.fn(async (refreshToken: string) => {
      if (refreshToken === 'rt-nathaly-plain') {
        throw new Error('Google 503');
      }
      return [
        {
          start: '2026-12-10T21:00:00.000Z',
          end: '2026-12-10T22:00:00.000Z',
        },
      ];
    });
    const { app, login, connectGoogle } = await setupCalendarTestApp({
      googleOverrides: { queryFreeBusy },
    });
    const thiagoCookie = await login('thiago', 'thiago-strong-password');
    const nathalyCookie = await login('nathaly', 'nathaly-strong-password');
    await connectGoogle('thiago', thiagoCookie, 'code-thiago');
    await connectGoogle('nathaly', nathalyCookie, 'code-nathaly');

    const res = await app.inject({
      method: 'GET',
      url: '/api/calendar/month?month=2026-12&tz=America/Sao_Paulo',
      headers: { cookie: thiagoCookie },
    });
    expect(res.statusCode).toBe(200);
    const data = res.json<CalendarMonthResponseDto>();
    expect(data.googleWarnings).toHaveLength(1);
    expect(data.googleWarnings[0]?.toLowerCase()).toContain('nathaly');
    expect(data.days.find((d) => d.date === '2026-12-10')?.kind).toBe('busy');
    await app.close();
  });

  it('dual-syncs POST/PATCH/DELETE to both partners, tolerates partial Google failures, and notifies partner', async () => {
    const createEvent = vi.fn(async (refreshToken: string) => {
      if (refreshToken === 'rt-thiago-plain') return 'g-thiago-1';
      return 'g-nathaly-1';
    });
    const updateEvent = vi.fn(async () => undefined);
    const deleteEvent = vi.fn(async () => undefined);
    const pushService = createMockPushService();

    const { app, login, connectGoogle, calendarRepo, getUserId } =
      await setupCalendarTestApp({
        googleOverrides: { createEvent, updateEvent, deleteEvent },
        pushService,
      });

    const thiagoCookie = await login('thiago', 'thiago-strong-password');
    const nathalyCookie = await login('nathaly', 'nathaly-strong-password');
    const nathalyId = getUserId('nathaly');
    await connectGoogle('thiago', thiagoCookie, 'code-thiago');
    await connectGoogle('nathaly', nathalyCookie, 'code-nathaly');

    // Update Thiago target calendar to verify custom targetCalendarId is used
    await app.inject({
      method: 'PATCH',
      url: '/api/calendar/google/preferences',
      headers: { cookie: thiagoCookie },
      payload: {
        targetCalendarId: 'thiago-work@group.calendar.google.com',
        freebusyCalendarIds: ['primary'],
      },
    });

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/calendar/events',
      headers: { cookie: thiagoCookie },
      payload: {
        title: 'Aniversário de namoro',
        description: 'Jantar especial',
        location: 'Restaurante Nos',
        startsAt: '2026-12-20T22:00:00.000Z',
        endsAt: '2026-12-21T01:00:00.000Z',
        allDay: false,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json<{
      event: CoupleEventDto;
      syncWarnings: string[];
    }>();
    expect(created.syncWarnings).toEqual([]);
    expect(created.event.googleSyncedThiago).toBe(true);
    expect(created.event.googleSyncedNathaly).toBe(true);
    expect(createEvent).toHaveBeenCalledWith(
      'rt-thiago-plain',
      'thiago-work@group.calendar.google.com',
      expect.objectContaining({ title: 'Aniversário de namoro' }),
    );
    expect(createEvent).toHaveBeenCalledWith(
      'rt-nathaly-plain',
      'primary',
      expect.objectContaining({ title: 'Aniversário de namoro' }),
    );
    const savedRecord = await calendarRepo.findEventById(created.event.id);
    expect(savedRecord?.googleEventIdThiago).toBe('g-thiago-1');
    expect(savedRecord?.googleEventIdNathaly).toBe('g-nathaly-1');
    expect(pushService.notifyPartner).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientId: nathalyId,
        deepLink: '/app/hub/agenda',
      }),
    );

    // Invalid merged interval on PATCH (endsAt before existing startsAt) -> 400
    const badPatch = await app.inject({
      method: 'PATCH',
      url: `/api/calendar/events/${created.event.id}`,
      headers: { cookie: thiagoCookie },
      payload: { endsAt: '2026-12-20T21:00:00.000Z' },
    });
    expect(badPatch.statusCode).toBe(400);

    // Valid PATCH updates both Google calendars
    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/calendar/events/${created.event.id}`,
      headers: { cookie: thiagoCookie },
      payload: { title: 'Jantar romântico' },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(updateEvent).toHaveBeenCalledWith(
      'rt-thiago-plain',
      'thiago-work@group.calendar.google.com',
      'g-thiago-1',
      expect.objectContaining({ title: 'Jantar romântico' }),
    );
    expect(updateEvent).toHaveBeenCalledWith(
      'rt-nathaly-plain',
      'primary',
      'g-nathaly-1',
      expect.objectContaining({ title: 'Jantar romântico' }),
    );

    // DELETE removes both Google events
    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/calendar/events/${created.event.id}`,
      headers: { cookie: thiagoCookie },
    });
    expect(delRes.statusCode).toBe(200);
    expect(delRes.json<{ ok: boolean; syncWarnings: string[] }>()).toEqual({
      ok: true,
      syncWarnings: [],
    });
    expect(deleteEvent).toHaveBeenCalledWith(
      'rt-thiago-plain',
      'thiago-work@group.calendar.google.com',
      'g-thiago-1',
    );
    expect(deleteEvent).toHaveBeenCalledWith(
      'rt-nathaly-plain',
      'primary',
      'g-nathaly-1',
    );

    await app.close();
  });

  it('persists local event and returns syncWarnings when partner Google API or push fails', async () => {
    const createEvent = vi.fn(async (refreshToken: string) => {
      if (refreshToken === 'rt-nathaly-plain') {
        throw new Error('Google quota exceeded');
      }
      return 'g-thiago-ok';
    });
    const pushService = createMockPushService();
    pushService.notifyPartner.mockRejectedValueOnce(new Error('Push offline'));

    const { app, login, connectGoogle, calendarRepo } =
      await setupCalendarTestApp({
        googleOverrides: { createEvent },
        pushService,
      });

    const thiagoCookie = await login('thiago', 'thiago-strong-password');
    const nathalyCookie = await login('nathaly', 'nathaly-strong-password');
    await connectGoogle('thiago', thiagoCookie, 'code-thiago');
    await connectGoogle('nathaly', nathalyCookie, 'code-nathaly');

    const res = await app.inject({
      method: 'POST',
      url: '/api/calendar/events',
      headers: { cookie: thiagoCookie },
      payload: {
        title: 'Café da manhã',
        startsAt: '2026-12-22T12:00:00.000Z',
        endsAt: '2026-12-22T13:30:00.000Z',
        allDay: false,
      },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json<{ event: CoupleEventDto; syncWarnings: string[] }>();
    expect(body.event.googleSyncedThiago).toBe(true);
    expect(body.event.googleSyncedNathaly).toBe(false);
    expect(body.syncWarnings).toHaveLength(1);
    expect(body.syncWarnings[0]?.toLowerCase()).toContain('nathaly');

    const saved = await calendarRepo.findEventById(body.event.id);
    expect(saved?.googleEventIdThiago).toBe('g-thiago-ok');
    expect(saved?.googleEventIdNathaly).toBeNull();
    await app.close();
  });

  it('rejects linking partner secret gift idea on POST and PATCH', async () => {
    const secretIdeaId = randomUUID();
    const accessibleIdeaId = randomUUID();
    const createEvent = vi.fn(async () => 'g-evt');
    const findAccessibleIdeaById = vi.fn(
      async (id: string, _viewerUserId: string) =>
        id === accessibleIdeaId ? { id } : null,
    );

    const { app, login, calendarRepo } = await setupCalendarTestApp({
      googleOverrides: { createEvent },
      findAccessibleIdeaById,
    });
    const thiagoCookie = await login('thiago', 'thiago-strong-password');

    const badPost = await app.inject({
      method: 'POST',
      url: '/api/calendar/events',
      headers: { cookie: thiagoCookie },
      payload: {
        title: 'Surpresa',
        startsAt: '2026-12-25T20:00:00.000Z',
        endsAt: '2026-12-25T22:00:00.000Z',
        allDay: false,
        linkedIdeaId: secretIdeaId,
      },
    });
    expect([400, 404]).toContain(badPost.statusCode);
    expect(createEvent).not.toHaveBeenCalled();

    const goodPost = await app.inject({
      method: 'POST',
      url: '/api/calendar/events',
      headers: { cookie: thiagoCookie },
      payload: {
        title: 'Jantar planejado',
        startsAt: '2026-12-25T20:00:00.000Z',
        endsAt: '2026-12-25T22:00:00.000Z',
        allDay: false,
        linkedIdeaId: accessibleIdeaId,
      },
    });
    expect(goodPost.statusCode).toBe(201);
    const created = goodPost.json<{ event: CoupleEventDto }>().event;
    expect(created.linkedIdeaId).toBe(accessibleIdeaId);

    const badPatch = await app.inject({
      method: 'PATCH',
      url: `/api/calendar/events/${created.id}`,
      headers: { cookie: thiagoCookie },
      payload: { linkedIdeaId: secretIdeaId },
    });
    expect([400, 404]).toContain(badPatch.statusCode);
    const unchanged = await calendarRepo.findEventById(created.id);
    expect(unchanged?.linkedIdeaId).toBe(accessibleIdeaId);

    await app.close();
  });

  it('rejects owner linking their own secret gift idea (isSecret: true) on POST and PATCH with 400', async () => {
    const ownerSecretIdeaId = randomUUID();
    const sharedIdeaId = randomUUID();
    const createEvent = vi.fn(async () => 'g-evt');
    const findAccessibleIdeaById = vi.fn(
      async (id: string, _viewerUserId: string) => {
        if (id === ownerSecretIdeaId) {
          return { id, isSecret: true };
        }
        if (id === sharedIdeaId) {
          return { id, isSecret: false };
        }
        return null;
      },
    );

    const { app, login, calendarRepo } = await setupCalendarTestApp({
      googleOverrides: { createEvent },
      findAccessibleIdeaById,
    });
    const thiagoCookie = await login('thiago', 'thiago-strong-password');

    const badPost = await app.inject({
      method: 'POST',
      url: '/api/calendar/events',
      headers: { cookie: thiagoCookie },
      payload: {
        title: 'Entrega surpresa',
        startsAt: '2026-12-25T20:00:00.000Z',
        endsAt: '2026-12-25T22:00:00.000Z',
        allDay: false,
        linkedIdeaId: ownerSecretIdeaId,
      },
    });
    expect(badPost.statusCode).toBe(400);
    expect(badPost.json<{ error: string }>().error).toBe(
      'Ideias secretas não podem ser vinculadas à agenda compartilhada',
    );
    expect(createEvent).not.toHaveBeenCalled();

    const goodPost = await app.inject({
      method: 'POST',
      url: '/api/calendar/events',
      headers: { cookie: thiagoCookie },
      payload: {
        title: 'Jantar compartilhado',
        startsAt: '2026-12-25T20:00:00.000Z',
        endsAt: '2026-12-25T22:00:00.000Z',
        allDay: false,
        linkedIdeaId: sharedIdeaId,
      },
    });
    expect(goodPost.statusCode).toBe(201);
    const created = goodPost.json<{ event: CoupleEventDto }>().event;

    const badPatch = await app.inject({
      method: 'PATCH',
      url: `/api/calendar/events/${created.id}`,
      headers: { cookie: thiagoCookie },
      payload: { linkedIdeaId: ownerSecretIdeaId },
    });
    expect(badPatch.statusCode).toBe(400);
    expect(badPatch.json<{ error: string }>().error).toBe(
      'Ideias secretas não podem ser vinculadas à agenda compartilhada',
    );
    const unchanged = await calendarRepo.findEventById(created.id);
    expect(unchanged?.linkedIdeaId).toBe(sharedIdeaId);

    await app.close();
  });

  it('returns calendarsError: true and empty calendars when Google listCalendars throws', async () => {
    const listCalendars = vi.fn(async () => {
      throw new Error('invalid_grant');
    });
    const { app, login, connectGoogle } = await setupCalendarTestApp({
      googleOverrides: { listCalendars },
    });
    const thiagoCookie = await login('thiago', 'thiago-strong-password');
    await connectGoogle('thiago', thiagoCookie, 'code-thiago');

    const statusRes = await app.inject({
      method: 'GET',
      url: '/api/calendar/google/status',
      headers: { cookie: thiagoCookie },
    });
    expect(statusRes.statusCode).toBe(200);
    const status = statusRes.json<GoogleCalendarStatusDto>();
    expect(status.calendars).toEqual([]);
    expect(status.calendarsError).toBe(true);
    expect(
      status.partners.find((p) => p.username === 'thiago')?.connected,
    ).toBe(true);

    await app.close();
  });

  it('exposes getNextUpcomingEvent returning earliest event starting at or after now', async () => {
    const { app, login, calendarService } = await setupCalendarTestApp();
    const thiagoCookie = await login('thiago', 'thiago-strong-password');

    expect(
      await calendarService.getNextUpcomingEvent(
        new Date('2026-12-10T00:00:00.000Z'),
      ),
    ).toBeNull();

    // Past event
    await app.inject({
      method: 'POST',
      url: '/api/calendar/events',
      headers: { cookie: thiagoCookie },
      payload: {
        title: 'Evento passado',
        startsAt: '2026-12-01T20:00:00.000Z',
        endsAt: '2026-12-01T22:00:00.000Z',
        allDay: false,
      },
    });
    // Later future event
    await app.inject({
      method: 'POST',
      url: '/api/calendar/events',
      headers: { cookie: thiagoCookie },
      payload: {
        title: 'Viagem',
        location: 'Campos do Jordão',
        startsAt: '2026-12-30T10:00:00.000Z',
        endsAt: '2026-12-31T20:00:00.000Z',
        allDay: false,
      },
    });
    // Earlier future event
    const nextRes = await app.inject({
      method: 'POST',
      url: '/api/calendar/events',
      headers: { cookie: thiagoCookie },
      payload: {
        title: 'Piquenique',
        location: 'Parque Ibirapuera',
        startsAt: '2026-12-15T18:00:00.000Z',
        endsAt: '2026-12-15T20:00:00.000Z',
        allDay: false,
      },
    });
    const nextEvent = nextRes.json<{ event: CoupleEventDto }>().event;

    const upcoming = await calendarService.getNextUpcomingEvent(
      new Date('2026-12-10T15:00:00.000Z'),
    );
    expect(upcoming).toEqual({
      id: nextEvent.id,
      title: 'Piquenique',
      startsAt: '2026-12-15T18:00:00.000Z',
      endsAt: '2026-12-15T20:00:00.000Z',
      allDay: false,
      location: 'Parque Ibirapuera',
    });
    expect(widgetSummaryDtoSchema.shape.nextEvent.parse(upcoming)).toEqual(
      upcoming,
    );

    await app.close();
  });

  it('builds Google PATCH payloads with explicit nulls for cleared fields and allDay toggles', () => {
    const allDayPatch = toGoogleEventRequestBody(
      {
        title: 'Viagem',
        description: null,
        location: null,
        startsAt: '2026-12-24T00:00:00.000Z',
        endsAt: '2026-12-25T00:00:00.000Z',
        allDay: true,
      },
      'patch',
    );
    expect(allDayPatch).toEqual({
      summary: 'Viagem',
      description: null,
      location: null,
      start: { date: '2026-12-24', dateTime: null, timeZone: null },
      end: { date: '2026-12-25', dateTime: null, timeZone: null },
    });

    const timedPatch = toGoogleEventRequestBody(
      {
        title: 'Jantar',
        description: null,
        location: 'Restaurante',
        startsAt: '2026-12-24T22:00:00.000Z',
        endsAt: '2026-12-25T00:00:00.000Z',
        allDay: false,
        timeZone: 'America/Sao_Paulo',
      },
      'patch',
    );
    expect(timedPatch).toEqual({
      summary: 'Jantar',
      description: null,
      location: 'Restaurante',
      start: {
        dateTime: '2026-12-24T22:00:00.000Z',
        timeZone: 'America/Sao_Paulo',
        date: null,
      },
      end: {
        dateTime: '2026-12-25T00:00:00.000Z',
        timeZone: 'America/Sao_Paulo',
        date: null,
      },
    });
  });

  it('normalizes BRT (-03:00) 1-day, multi-day, and legacy UTC-shifted all-day events accurately', async () => {
    const createEvent = vi.fn(async () => 'g-allday-1');
    const { app, login, connectGoogle, calendarRepo, getUserId } =
      await setupCalendarTestApp({
        googleOverrides: { createEvent },
      });

    const thiagoCookie = await login('thiago', 'thiago-strong-password');
    const thiagoId = getUserId('thiago');
    await connectGoogle('thiago', thiagoCookie, 'code-thiago');

    // 1. BRT 1-day exclusive midnight (-03:00)
    const oneDayExclRes = await app.inject({
      method: 'POST',
      url: '/api/calendar/events',
      headers: { cookie: thiagoCookie },
      payload: {
        title: 'Véspera exclusiva',
        startsAt: '2026-12-24T00:00:00-03:00',
        endsAt: '2026-12-25T00:00:00-03:00',
        allDay: true,
      },
    });
    expect(oneDayExclRes.statusCode).toBe(201);
    const oneDayExcl = oneDayExclRes.json<{ event: CoupleEventDto }>().event;
    expect(oneDayExcl.startsAt).toBe('2026-12-24T00:00:00.000Z');
    expect(oneDayExcl.endsAt).toBe('2026-12-25T00:00:00.000Z');
    expect(
      toGoogleEventRequestBody(
        {
          title: oneDayExcl.title,
          startsAt: oneDayExcl.startsAt,
          endsAt: oneDayExcl.endsAt,
          allDay: true,
        },
        'insert',
      ),
    ).toMatchObject({
      start: { date: '2026-12-24' },
      end: { date: '2026-12-25' },
    });

    // 2. BRT 1-day inclusive end-of-day (-03:00)
    const oneDayInclRes = await app.inject({
      method: 'POST',
      url: '/api/calendar/events',
      headers: { cookie: thiagoCookie },
      payload: {
        title: 'Véspera inclusiva',
        startsAt: '2026-12-24T00:00:00-03:00',
        endsAt: '2026-12-24T23:59:59-03:00',
        allDay: true,
      },
    });
    expect(oneDayInclRes.statusCode).toBe(201);
    const oneDayIncl = oneDayInclRes.json<{ event: CoupleEventDto }>().event;
    expect(oneDayIncl.startsAt).toBe('2026-12-24T00:00:00.000Z');
    expect(oneDayIncl.endsAt).toBe('2026-12-25T00:00:00.000Z');

    // 3. BRT 2-day inclusive (-03:00) -> 2026-12-24 and 2026-12-25, Google end.date 2026-12-26
    const twoDayRes = await app.inject({
      method: 'POST',
      url: '/api/calendar/events',
      headers: { cookie: thiagoCookie },
      payload: {
        title: 'Natal completo',
        startsAt: '2026-12-24T00:00:00-03:00',
        endsAt: '2026-12-25T23:59:59-03:00',
        allDay: true,
      },
    });
    expect(twoDayRes.statusCode).toBe(201);
    const twoDay = twoDayRes.json<{ event: CoupleEventDto }>().event;
    expect(twoDay.startsAt).toBe('2026-12-24T00:00:00.000Z');
    expect(twoDay.endsAt).toBe('2026-12-26T00:00:00.000Z');
    expect(
      toGoogleEventRequestBody(
        {
          title: twoDay.title,
          startsAt: twoDay.startsAt,
          endsAt: twoDay.endsAt,
          allDay: true,
        },
        'insert',
      ),
    ).toMatchObject({
      start: { date: '2026-12-24' },
      end: { date: '2026-12-26' },
    });

    // 4. Legacy UTC-shifted BRT 1-day row stored directly in repository
    await calendarRepo.createEvent({
      title: 'Legado BRT',
      description: null,
      location: null,
      startsAt: new Date('2026-12-20T03:00:00.000Z'),
      endsAt: new Date('2026-12-21T02:59:59.000Z'),
      allDay: true,
      linkedIdeaId: null,
      createdByUserId: thiagoId,
    });

    const monthRes = await app.inject({
      method: 'GET',
      url: '/api/calendar/month?month=2026-12&tz=America/Sao_Paulo',
      headers: { cookie: thiagoCookie },
    });
    expect(monthRes.statusCode).toBe(200);
    const days = monthRes.json<CalendarMonthResponseDto>().days;
    const day20 = days.find((d) => d.date === '2026-12-20')!;
    const day21 = days.find((d) => d.date === '2026-12-21')!;
    const day24 = days.find((d) => d.date === '2026-12-24')!;
    const day25 = days.find((d) => d.date === '2026-12-25')!;
    const day26 = days.find((d) => d.date === '2026-12-26')!;

    expect(day20.events.map((e) => e.title)).toEqual(['Legado BRT']);
    expect(day21.events).toEqual([]);
    expect(day24.events.map((e) => e.title).sort()).toEqual([
      'Natal completo',
      'Véspera exclusiva',
      'Véspera inclusiva',
    ]);
    expect(day25.events.map((e) => e.title)).toEqual(['Natal completo']);
    expect(day26.events).toEqual([]);

    await app.close();
  });

  it('preserves untouched bound on partial PATCH of all-day events with BRT (-03:00) offset', async () => {
    const updateEvent = vi.fn(async () => undefined);
    const { app, login, connectGoogle } = await setupCalendarTestApp({
      googleOverrides: { updateEvent },
    });

    const thiagoCookie = await login('thiago', 'thiago-strong-password');
    await connectGoogle('thiago', thiagoCookie, 'code-thiago');

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/calendar/events',
      headers: { cookie: thiagoCookie },
      payload: {
        title: 'Ceia',
        startsAt: '2026-12-24T00:00:00-03:00',
        endsAt: '2026-12-25T00:00:00-03:00',
        allDay: true,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json<{ event: CoupleEventDto }>().event;
    expect(created.startsAt).toBe('2026-12-24T00:00:00.000Z');
    expect(created.endsAt).toBe('2026-12-25T00:00:00.000Z');

    // 1. Patch ONLY endsAt in BRT -> keeps startsAt on 2026-12-24, extends endsAt to 2026-12-26
    const patchEndRes = await app.inject({
      method: 'PATCH',
      url: `/api/calendar/events/${created.id}`,
      headers: { cookie: thiagoCookie },
      payload: { endsAt: '2026-12-25T23:59:59-03:00' },
    });
    expect(patchEndRes.statusCode).toBe(200);
    const afterEndPatch = patchEndRes.json<{ event: CoupleEventDto }>().event;
    expect(afterEndPatch.startsAt).toBe('2026-12-24T00:00:00.000Z');
    expect(afterEndPatch.endsAt).toBe('2026-12-26T00:00:00.000Z');

    const monthAfterEnd = await app.inject({
      method: 'GET',
      url: '/api/calendar/month?month=2026-12&tz=America/Sao_Paulo',
      headers: { cookie: thiagoCookie },
    });
    const daysAfterEnd = monthAfterEnd.json<CalendarMonthResponseDto>().days;
    expect(daysAfterEnd.find((d) => d.date === '2026-12-23')!.events).toEqual(
      [],
    );
    expect(
      daysAfterEnd.find((d) => d.date === '2026-12-24')!.events.map((e) => e.id),
    ).toEqual([created.id]);
    expect(
      daysAfterEnd.find((d) => d.date === '2026-12-25')!.events.map((e) => e.id),
    ).toEqual([created.id]);
    expect(daysAfterEnd.find((d) => d.date === '2026-12-26')!.events).toEqual(
      [],
    );

    // 2. Patch ONLY startsAt in BRT on a fresh Dec 24 event -> keeps endsAt on 2026-12-25
    const createRes2 = await app.inject({
      method: 'POST',
      url: '/api/calendar/events',
      headers: { cookie: thiagoCookie },
      payload: {
        title: 'Viagem',
        startsAt: '2026-12-24T00:00:00-03:00',
        endsAt: '2026-12-25T00:00:00-03:00',
        allDay: true,
      },
    });
    const created2 = createRes2.json<{ event: CoupleEventDto }>().event;

    const patchStartRes = await app.inject({
      method: 'PATCH',
      url: `/api/calendar/events/${created2.id}`,
      headers: { cookie: thiagoCookie },
      payload: { startsAt: '2026-12-23T00:00:00-03:00' },
    });
    expect(patchStartRes.statusCode).toBe(200);
    const afterStartPatch = patchStartRes.json<{ event: CoupleEventDto }>().event;
    expect(afterStartPatch.startsAt).toBe('2026-12-23T00:00:00.000Z');
    expect(afterStartPatch.endsAt).toBe('2026-12-25T00:00:00.000Z');

    // 3. Invalid partial PATCH producing endExclusive <= startDate -> 400
    const badPatchRes = await app.inject({
      method: 'PATCH',
      url: `/api/calendar/events/${created2.id}`,
      headers: { cookie: thiagoCookie },
      payload: { startsAt: '2026-12-25T00:00:00-03:00' },
    });
    expect(badPatchRes.statusCode).toBe(400);

    const badEndPatchRes = await app.inject({
      method: 'PATCH',
      url: `/api/calendar/events/${created2.id}`,
      headers: { cookie: thiagoCookie },
      payload: { endsAt: '2026-12-23T00:00:00-03:00' },
    });
    expect(badEndPatchRes.statusCode).toBe(400);

    await app.close();
  });

  it('includes Brazilian & Google holidays as non-busy days, lists partner Google appointments with title privacy, and shows calendar-enabled counters', async () => {
    const queryFreeBusy = vi.fn(async () => [
      {
        start: '2026-06-15T12:00:00-03:00',
        end: '2026-06-15T14:00:00-03:00',
      },
    ]);
    const listEvents = vi.fn(async (refreshToken: string) => {
      if (refreshToken === 'rt-thiago-plain') {
        return [
          {
            id: 'g-thiago-1',
            calendarId: 'primary',
            summary: 'Dentista',
            location: 'Clínica Centro',
            startsAt: '2026-06-15T12:00:00-03:00',
            endsAt: '2026-06-15T14:00:00-03:00',
            allDay: false,
            transparent: false,
            isHolidayCalendar: false,
          },
          {
            id: 'g-holiday-1',
            calendarId: 'pt.brazilian#holiday@group.v.calendar.google.com',
            summary: 'Corpus Christi',
            location: null,
            startsAt: '2026-06-04T00:00:00.000Z',
            endsAt: '2026-06-05T00:00:00.000Z',
            allDay: true,
            transparent: true,
            isHolidayCalendar: true,
          },
          {
            id: 'g-holiday-local',
            calendarId: 'pt.brazilian#holiday@group.v.calendar.google.com',
            summary: 'Aniversário da Cidade',
            location: null,
            startsAt: '2026-06-18T00:00:00.000Z',
            endsAt: '2026-06-19T00:00:00.000Z',
            allDay: true,
            transparent: true,
            isHolidayCalendar: true,
          },
        ];
      }
      return [];
    });

    const { app, login, connectGoogle } = await setupCalendarTestApp({
      googleOverrides: { queryFreeBusy, listEvents },
      listCounters: async () => [
        {
          id: 'cnt-anniv',
          title: 'Dias juntos',
          mode: 'count_up',
          referenceDate: '2024-06-12',
          accentColor: 'pink',
          showInCalendar: true,
        },
        {
          id: 'cnt-hidden',
          title: 'Oculto',
          mode: 'count_up',
          referenceDate: '2024-06-12',
          accentColor: 'blue',
          showInCalendar: false,
        },
      ],
    });

    const thiagoCookie = await login('thiago', 'thiago-strong-password');
    const nathalyCookie = await login('nathaly', 'nathaly-strong-password');
    await connectGoogle('thiago', thiagoCookie, 'code-thiago');

    // Include Google's holiday calendar in Thiago's selected calendars
    const prefsRes = await app.inject({
      method: 'PATCH',
      url: '/api/calendar/google/preferences',
      headers: { cookie: thiagoCookie },
      payload: {
        targetCalendarId: 'primary',
        freebusyCalendarIds: [
          'primary',
          'pt.brazilian#holiday@group.v.calendar.google.com',
        ],
        shareEventTitles: true,
      },
    });
    expect(prefsRes.statusCode).toBe(200);
    expect(prefsRes.json<GoogleCalendarStatusDto>().shareEventTitles).toBe(true);

    // Fetch June 2026 as Nathaly
    const monthRes = await app.inject({
      method: 'GET',
      url: '/api/calendar/month?month=2026-06&tz=America/Sao_Paulo',
      headers: { cookie: nathalyCookie },
    });
    expect(monthRes.statusCode).toBe(200);
    const body = monthRes.json<CalendarMonthResponseDto>();

    // Holiday calendar MUST be excluded from queryFreeBusy
    expect(queryFreeBusy).toHaveBeenCalledWith(
      'rt-thiago-plain',
      expect.objectContaining({ calendarIds: ['primary'] }),
    );

    // 2026-06-04: Corpus Christi (deduplicated against built-in Brazilian holiday) and remains free_all_day!
    const corpus = body.days.find((d) => d.date === '2026-06-04')!;
    expect(corpus.kind).toBe('free_all_day');
    expect(corpus.holidays).toEqual([
      { name: 'Corpus Christi', source: 'brazil' },
    ]);

    // 2026-06-18: Extra Google holiday is shown as holiday and NOT busy
    const localHoliday = body.days.find((d) => d.date === '2026-06-18')!;
    expect(localHoliday.kind).toBe('free_all_day');
    expect(localHoliday.holidays).toEqual([
      { name: 'Aniversário da Cidade', source: 'google' },
    ]);
    expect(localHoliday.googleEvents).toEqual([]);

    // 2026-06-12: Counter anniversary appears; hidden counter does not
    const annivDay = body.days.find((d) => d.date === '2026-06-12')!;
    expect(annivDay.counters).toEqual([
      {
        id: 'cnt-anniv',
        title: 'Dias juntos',
        mode: 'count_up',
        referenceDate: '2024-06-12',
        accentColor: 'pink',
        isAnniversary: true,
        anniversaryYears: 2,
      },
    ]);

    // 2026-06-15: Thiago's appointment visible with title when shareEventTitles is true
    const apptDay = body.days.find((d) => d.date === '2026-06-15')!;
    expect(apptDay.googleEvents).toHaveLength(1);
    expect(apptDay.googleEvents[0]).toMatchObject({
      ownerUsername: 'thiago',
      title: 'Dentista',
      location: 'Clínica Centro',
      hiddenTitle: false,
    });

    // Now Thiago hides his event titles from partner
    const hidePrefs = await app.inject({
      method: 'PATCH',
      url: '/api/calendar/google/preferences',
      headers: { cookie: thiagoCookie },
      payload: {
        targetCalendarId: 'primary',
        freebusyCalendarIds: ['primary'],
        shareEventTitles: false,
      },
    });
    expect(hidePrefs.statusCode).toBe(200);
    expect(hidePrefs.json<GoogleCalendarStatusDto>().shareEventTitles).toBe(false);

    // Nathaly sees masked "Ocupado" with null location
    const nathalyRes = await app.inject({
      method: 'GET',
      url: '/api/calendar/month?month=2026-06&tz=America/Sao_Paulo',
      headers: { cookie: nathalyCookie },
    });
    const maskedEvent = nathalyRes
      .json<CalendarMonthResponseDto>()
      .days.find((d) => d.date === '2026-06-15')!.googleEvents[0]!;
    expect(maskedEvent.title).toBe('Ocupado');
    expect(maskedEvent.location).toBeNull();
    expect(maskedEvent.hiddenTitle).toBe(true);

    // Thiago still sees his own event title
    const thiagoRes = await app.inject({
      method: 'GET',
      url: '/api/calendar/month?month=2026-06&tz=America/Sao_Paulo',
      headers: { cookie: thiagoCookie },
    });
    const ownEvent = thiagoRes
      .json<CalendarMonthResponseDto>()
      .days.find((d) => d.date === '2026-06-15')!.googleEvents[0]!;
    expect(ownEvent.title).toBe('Dentista');
    expect(ownEvent.hiddenTitle).toBe(false);

    await app.close();
  });
});
