import type {
  SacCategorySummary,
  SacMessageDto,
  SacTicketDetailDto,
  SacTicketDto,
  SacTriageResponseDto,
} from '@nos/shared';
import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { loadEnv } from '../config/env.js';
import { authPlugin } from '../plugins/auth.plugin.js';
import {
  createAuthService,
  SESSION_COOKIE_NAME,
} from '../services/auth.service.js';
import { createInMemoryAuthRepository } from '../services/auth.test-helpers.js';
import {
  GeminiConfigError,
  GeminiUnavailableError,
  type GeminiService,
} from '../services/gemini.service.js';
import type { PushService } from '../services/push.service.js';
import { createSacService } from '../services/sac.service.js';
import { createInMemorySacRepository } from '../services/sac.test-helpers.js';
import { authRoutes } from './auth.routes.js';
import { sacRoutes } from './sac.routes.js';

function getSetCookies(header: string | string[] | undefined): string[] {
  if (!header) return [];
  return Array.isArray(header) ? header : [header];
}

function cookiePair(setCookie: string): string {
  return setCookie.split(';')[0] ?? setCookie;
}

function createMockGeminiService(
  overrides: Partial<GeminiService> = {},
): GeminiService {
  const defaultTriage: SacTriageResponseDto = {
    reply:
      'Prezada parte reclamante, registramos preliminarmente o ocorrido. Confirma o protocolo?',
    readyToConfirm: true,
    missingFields: [],
    draft: {
      category: 'pontualidade',
      severity: 'moderado',
      summary: 'Atraso no jantar combinado',
      details: 'Chegou 40 minutos depois do horário acordado sem avisar antes.',
      expectedResolution: 'Avisar com antecedência quando houver imprevisto.',
      incidentDate: '2026-12-27',
    },
  };

  return {
    isConfigured: vi.fn(() => true),
    generateFoodSuggestions: vi.fn(),
    generateDateSuggestions: vi.fn(),
    generateGiftSuggestions: vi.fn(),
    runSacTriageTurn: vi.fn(async () => defaultTriage),
    generateSacReplyDrafts: vi.fn(async () => [
      'Prezada parte reclamante, protocolo recebido e em análise imediata. Reconheço o atraso e peço desculpas.',
      'Amor, você tem razão em cobrar o aviso. Prometo avisar sempre que algo atrasar.',
    ]),
    ...overrides,
  };
}

function createMockPushService(): Pick<PushService, 'notifyPartner'> & {
  notifyPartner: ReturnType<typeof vi.fn<PushService['notifyPartner']>>;
} {
  return {
    notifyPartner: vi.fn<PushService['notifyPartner']>(async (input) => ({
      id: '00000000-0000-4000-8000-000000000099',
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

async function setupSacTestApp(
  options: {
    geminiService?: GeminiService;
    pushService?: ReturnType<typeof createMockPushService>;
    now?: () => Date;
    aiRateLimit?: { max: number; timeWindow: string | number };
  } = {},
) {
  const env = loadEnv({
    NODE_ENV: 'test',
    APP_URL: 'https://nos.example',
  });

  const authRepo = createInMemoryAuthRepository();
  const authService = createAuthService(authRepo);
  await authService.seedCoupleUsers({
    thiago: 'thiago-strong-password',
    nathaly: 'nathaly-strong-password',
  });

  const fixedNow = options.now ?? (() => new Date('2026-12-28T22:00:00.000Z'));
  const geminiService = options.geminiService ?? createMockGeminiService();
  const pushService = options.pushService ?? createMockPushService();
  const sacRepo = createInMemorySacRepository({
    getUsers: () => authRepo.getUsers(),
    now: fixedNow,
  });
  const sacService = createSacService(sacRepo, {
    geminiService,
    pushService,
    now: fixedNow,
  });

  const app = Fastify({ logger: false });
  await app.register(authPlugin, { env, authService });
  await app.register(authRoutes, { env, authService });
  await app.register(sacRoutes, {
    sacService,
    aiRateLimit: options.aiRateLimit,
  });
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

  return {
    app,
    login,
    authRepo,
    geminiService,
    pushService,
    sacService,
  };
}

const sampleTicketPayload = {
  category: 'pontualidade' as const,
  severity: 'moderado' as const,
  summary: 'Atraso no jantar combinado',
  details: 'Chegou 40 minutos depois do horário acordado sem avisar antes.',
  expectedResolution: 'Avisar com antecedência quando houver imprevisto.',
  incidentDate: '2026-12-27',
  rawTranscript: [
    { role: 'user' as const, content: 'Ela atrasou pro jantar ontem.' },
    { role: 'assistant' as const, content: 'Prezado reclamante, anotado.' },
  ],
};

describe('SAC do Casal routes (/api/sac/*)', () => {
  it('returns 401 on all /api/sac/* endpoints when unauthenticated', async () => {
    const { app } = await setupSacTestApp();
    const fakeId = '00000000-0000-4000-8000-000000000001';

    const responses = await Promise.all([
      app.inject({
        method: 'POST',
        url: '/api/sac/triage',
        payload: { turns: [{ role: 'user', content: 'Quero reclamar' }] },
      }),
      app.inject({
        method: 'POST',
        url: '/api/sac/tickets',
        payload: sampleTicketPayload,
      }),
      app.inject({ method: 'GET', url: '/api/sac/tickets' }),
      app.inject({ method: 'GET', url: `/api/sac/tickets/${fakeId}` }),
      app.inject({
        method: 'POST',
        url: `/api/sac/tickets/${fakeId}/messages`,
        payload: { body: 'Mensagem' },
      }),
      app.inject({
        method: 'POST',
        url: `/api/sac/tickets/${fakeId}/ai-reply`,
        payload: { tone: 'formal_meme' },
      }),
      app.inject({
        method: 'PATCH',
        url: `/api/sac/tickets/${fakeId}/status`,
        payload: { toStatus: 'CANCELADA' },
      }),
    ]);

    for (const res of responses) {
      expect(res.statusCode).toBe(401);
    }

    await app.close();
  });

  it('runs triage via Gemini, returns structured draft, and maps Gemini errors to 503', async () => {
    const geminiService = createMockGeminiService();
    const { app, login } = await setupSacTestApp({ geminiService });
    const thiagoCookie = await login('thiago', 'thiago-strong-password');

    const badRes = await app.inject({
      method: 'POST',
      url: '/api/sac/triage',
      headers: { cookie: thiagoCookie },
      payload: { turns: [] },
    });
    expect(badRes.statusCode).toBe(400);

    const okRes = await app.inject({
      method: 'POST',
      url: '/api/sac/triage',
      headers: { cookie: thiagoCookie },
      payload: {
        turns: [{ role: 'user', content: 'Ela atrasou pro jantar ontem.' }],
      },
    });
    expect(okRes.statusCode).toBe(200);
    const body = okRes.json<SacTriageResponseDto>();
    expect(body.readyToConfirm).toBe(true);
    expect(body.draft?.category).toBe('pontualidade');
    expect(geminiService.runSacTriageTurn).toHaveBeenCalledWith({
      complainantDisplayName: 'Thiago',
      respondentDisplayName: 'Nathaly',
      turns: [{ role: 'user', content: 'Ela atrasou pro jantar ontem.' }],
      todayIsoDate: '2026-12-28',
    });

    vi.mocked(geminiService.runSacTriageTurn).mockRejectedValueOnce(
      new GeminiConfigError('Gemini não configurado'),
    );
    const configErrRes = await app.inject({
      method: 'POST',
      url: '/api/sac/triage',
      headers: { cookie: thiagoCookie },
      payload: { turns: [{ role: 'user', content: 'Nova triagem' }] },
    });
    expect(configErrRes.statusCode).toBe(503);

    vi.mocked(geminiService.runSacTriageTurn).mockRejectedValueOnce(
      new GeminiUnavailableError('Gemini indisponível'),
    );
    const unavailableRes = await app.inject({
      method: 'POST',
      url: '/api/sac/triage',
      headers: { cookie: thiagoCookie },
      payload: { turns: [{ role: 'user', content: 'Outra triagem' }] },
    });
    expect(unavailableRes.statusCode).toBe(503);

    await app.close();
  });

  it('generates atomic sequential SAC-YYYY-NNNN protocols (including parallel Promise.all), logs history, and isolates push failures', async () => {
    const pushService = createMockPushService();
    const { app, login, authRepo } = await setupSacTestApp({ pushService });
    const thiagoCookie = await login('thiago', 'thiago-strong-password');
    const thiago = authRepo.getUsers().find((u) => u.username === 'thiago')!;
    const nathaly = authRepo.getUsers().find((u) => u.username === 'nathaly')!;

    const firstRes = await app.inject({
      method: 'POST',
      url: '/api/sac/tickets',
      headers: { cookie: thiagoCookie },
      payload: sampleTicketPayload,
    });
    expect(firstRes.statusCode).toBe(201);
    const firstDetail = firstRes.json<SacTicketDetailDto>();
    expect(firstDetail.ticket.protocolCode).toBe('SAC-2026-0001');
    expect(firstDetail.ticket.complainantId).toBe(thiago.id);
    expect(firstDetail.ticket.complainantUsername).toBe('thiago');
    expect(firstDetail.ticket.respondentId).toBe(nathaly.id);
    expect(firstDetail.ticket.respondentUsername).toBe('nathaly');
    expect(firstDetail.ticket.status).toBe('ABERTA');
    expect(firstDetail.messages).toEqual([]);
    expect(firstDetail.history).toHaveLength(1);
    expect(firstDetail.history[0]).toMatchObject({
      ticketId: firstDetail.ticket.id,
      fromStatus: null,
      toStatus: 'ABERTA',
      changedByUserId: thiago.id,
      changedByUsername: 'thiago',
    });

    expect(pushService.notifyPartner).toHaveBeenCalledTimes(1);
    expect(pushService.notifyPartner).toHaveBeenLastCalledWith(
      expect.objectContaining({
        senderId: thiago.id,
        recipientId: nathaly.id,
        deepLink: '/app/hub/sac',
      }),
    );

    // Push failure MUST NOT fail ticket creation
    pushService.notifyPartner.mockRejectedValueOnce(new Error('Push offline'));
    const secondRes = await app.inject({
      method: 'POST',
      url: '/api/sac/tickets',
      headers: { cookie: thiagoCookie },
      payload: { ...sampleTicketPayload, summary: 'Segunda ocorrência' },
    });
    expect(secondRes.statusCode).toBe(201);
    expect(secondRes.json<SacTicketDetailDto>().ticket.protocolCode).toBe(
      'SAC-2026-0002',
    );

    // Parallel submissions must generate strictly distinct sequential protocol codes
    const parallelResponses = await Promise.all(
      [1, 2, 3, 4].map((idx) =>
        app.inject({
          method: 'POST',
          url: '/api/sac/tickets',
          headers: { cookie: thiagoCookie },
          payload: { ...sampleTicketPayload, summary: `Paralelo ${idx}` },
        }),
      ),
    );
    for (const res of parallelResponses) {
      expect(res.statusCode).toBe(201);
    }
    const parallelCodes = parallelResponses
      .map((res) => res.json<SacTicketDetailDto>().ticket.protocolCode)
      .sort();
    expect(parallelCodes).toEqual([
      'SAC-2026-0003',
      'SAC-2026-0004',
      'SAC-2026-0005',
      'SAC-2026-0006',
    ]);

    await app.close();
  });

  it('enforces respondent/complainant roles, handles AI reply drafts, auto-transitions, reopen/resolve cycle, and blocks terminal edits', async () => {
    const geminiService = createMockGeminiService();
    const pushService = createMockPushService();
    let tick = 0;
    const { app, login, authRepo } = await setupSacTestApp({
      geminiService,
      pushService,
      now: () => new Date(Date.parse('2026-12-28T22:00:00.000Z') + tick++ * 1000),
    });

    const thiagoCookie = await login('thiago', 'thiago-strong-password');
    const nathalyCookie = await login('nathaly', 'nathaly-strong-password');
    const thiago = authRepo.getUsers().find((u) => u.username === 'thiago')!;
    const nathaly = authRepo.getUsers().find((u) => u.username === 'nathaly')!;

    // 404 on invalid UUID or nonexistent ticket
    for (const badId of [
      'not-a-uuid',
      '00000000-0000-4000-8000-000000000404',
    ]) {
      expect(
        (
          await app.inject({
            method: 'GET',
            url: `/api/sac/tickets/${badId}`,
            headers: { cookie: thiagoCookie },
          })
        ).statusCode,
      ).toBe(404);
      expect(
        (
          await app.inject({
            method: 'POST',
            url: `/api/sac/tickets/${badId}/messages`,
            headers: { cookie: thiagoCookie },
            payload: { body: 'Oi' },
          })
        ).statusCode,
      ).toBe(404);
      expect(
        (
          await app.inject({
            method: 'POST',
            url: `/api/sac/tickets/${badId}/ai-reply`,
            headers: { cookie: nathalyCookie },
            payload: { tone: 'formal_meme' },
          })
        ).statusCode,
      ).toBe(404);
      expect(
        (
          await app.inject({
            method: 'PATCH',
            url: `/api/sac/tickets/${badId}/status`,
            headers: { cookie: thiagoCookie },
            payload: { toStatus: 'CANCELADA' },
          })
        ).statusCode,
      ).toBe(404);
    }

    // Thiago opens ticket against Nathaly
    const openRes = await app.inject({
      method: 'POST',
      url: '/api/sac/tickets',
      headers: { cookie: thiagoCookie },
      payload: sampleTicketPayload,
    });
    expect(openRes.statusCode).toBe(201);
    const ticketId = openRes.json<SacTicketDetailDto>().ticket.id;
    pushService.notifyPartner.mockClear();

    // Review Focus #2: Respondent (Nathaly) CANNOT change ticket status -> 403
    const nathalyStatusRes = await app.inject({
      method: 'PATCH',
      url: `/api/sac/tickets/${ticketId}/status`,
      headers: { cookie: nathalyCookie },
      payload: { toStatus: 'CANCELADA' },
    });
    expect(nathalyStatusRes.statusCode).toBe(403);

    // Review Focus #2: Complainant (Thiago) CANNOT request AI reply -> 403
    const thiagoAiReplyRes = await app.inject({
      method: 'POST',
      url: `/api/sac/tickets/${ticketId}/ai-reply`,
      headers: { cookie: thiagoCookie },
      payload: { tone: 'formal_meme' },
    });
    expect(thiagoAiReplyRes.statusCode).toBe(403);
    expect(geminiService.generateSacReplyDrafts).not.toHaveBeenCalled();

    // Complainant cannot jump directly from ABERTA -> RESOLVIDA
    const invalidTransitionRes = await app.inject({
      method: 'PATCH',
      url: `/api/sac/tickets/${ticketId}/status`,
      headers: { cookie: thiagoCookie },
      payload: { toStatus: 'RESOLVIDA' },
    });
    expect(invalidTransitionRes.statusCode).toBe(400);

    // Nathaly requests AI reply drafts (formal_meme)
    const aiReplyRes = await app.inject({
      method: 'POST',
      url: `/api/sac/tickets/${ticketId}/ai-reply`,
      headers: { cookie: nathalyCookie },
      payload: { tone: 'formal_meme' },
    });
    expect(aiReplyRes.statusCode).toBe(200);
    const draftsBody = aiReplyRes.json<{ drafts: string[] }>();
    expect(draftsBody.drafts).toHaveLength(2);
    expect(geminiService.generateSacReplyDrafts).toHaveBeenCalledWith({
      respondentDisplayName: 'Nathaly',
      complainantDisplayName: 'Thiago',
      ticket: {
        protocolCode: 'SAC-2026-0001',
        category: 'pontualidade',
        severity: 'moderado',
        summary: sampleTicketPayload.summary,
        details: sampleTicketPayload.details,
        expectedResolution: sampleTicketPayload.expectedResolution,
      },
      tone: 'formal_meme',
    });

    // Nathaly posts reply with aiAssisted: true -> ABERTA -> RESPONDIDA + push to Thiago
    pushService.notifyPartner.mockRejectedValueOnce(new Error('Push flaky'));
    const replyRes = await app.inject({
      method: 'POST',
      url: `/api/sac/tickets/${ticketId}/messages`,
      headers: { cookie: nathalyCookie },
      payload: { body: draftsBody.drafts[0], aiAssisted: true },
    });
    expect(replyRes.statusCode).toBe(201);
    const replyBody = replyRes.json<{
      message: SacMessageDto;
      ticket: SacTicketDto;
    }>();
    expect(replyBody.message.aiAssisted).toBe(true);
    expect(replyBody.message.senderUsername).toBe('nathaly');
    expect(replyBody.ticket.status).toBe('RESPONDIDA');
    expect(pushService.notifyPartner).toHaveBeenLastCalledWith(
      expect.objectContaining({
        senderId: nathaly.id,
        recipientId: thiago.id,
        deepLink: '/app/hub/sac',
      }),
    );

    // Thiago follows up with a message while RESPONDIDA -> status remains RESPONDIDA
    const followUpRes = await app.inject({
      method: 'POST',
      url: `/api/sac/tickets/${ticketId}/messages`,
      headers: { cookie: thiagoCookie },
      payload: { body: 'Obrigado, mas ainda quero combinar melhor.' },
    });
    expect(followUpRes.statusCode).toBe(201);
    expect(followUpRes.json<{ ticket: SacTicketDto }>().ticket.status).toBe(
      'RESPONDIDA',
    );

    // Thiago transitions RESPONDIDA -> AINDA_PRECISA_MELHORAR with note
    pushService.notifyPartner.mockRejectedValueOnce(new Error('Push down'));
    const reopenRes = await app.inject({
      method: 'PATCH',
      url: `/api/sac/tickets/${ticketId}/status`,
      headers: { cookie: thiagoCookie },
      payload: {
        toStatus: 'AINDA_PRECISA_MELHORAR',
        note: '  Faltou combinar o aviso mínimo de 20min.  ',
      },
    });
    expect(reopenRes.statusCode).toBe(200);
    expect(reopenRes.json<SacTicketDetailDto>().ticket.status).toBe(
      'AINDA_PRECISA_MELHORAR',
    );
    expect(reopenRes.json<SacTicketDetailDto>().history.at(-1)).toMatchObject({
      fromStatus: 'RESPONDIDA',
      toStatus: 'AINDA_PRECISA_MELHORAR',
      note: 'Faltou combinar o aviso mínimo de 20min.',
    });
    expect(pushService.notifyPartner).toHaveBeenLastCalledWith(
      expect.objectContaining({
        senderId: thiago.id,
        recipientId: nathaly.id,
        deepLink: '/app/hub/sac',
      }),
    );

    // Nathaly replies again -> AINDA_PRECISA_MELHORAR -> RESPONDIDA
    const secondReplyRes = await app.inject({
      method: 'POST',
      url: `/api/sac/tickets/${ticketId}/messages`,
      headers: { cookie: nathalyCookie },
      payload: { body: 'Combinado, aviso sempre com 20min!' },
    });
    expect(secondReplyRes.statusCode).toBe(201);
    expect(secondReplyRes.json<{ ticket: SacTicketDto }>().ticket.status).toBe(
      'RESPONDIDA',
    );

    // Thiago resolves -> RESOLVIDA
    const resolveRes = await app.inject({
      method: 'PATCH',
      url: `/api/sac/tickets/${ticketId}/status`,
      headers: { cookie: thiagoCookie },
      payload: { toStatus: 'RESOLVIDA', note: 'Tudo alinhado!' },
    });
    expect(resolveRes.statusCode).toBe(200);
    const resolvedDetail = resolveRes.json<SacTicketDetailDto>();
    expect(resolvedDetail.ticket.status).toBe('RESOLVIDA');
    expect(resolvedDetail.messages).toHaveLength(3);
    expect(
      resolvedDetail.history.map((entry) => [entry.fromStatus, entry.toStatus]),
    ).toEqual([
      [null, 'ABERTA'],
      ['ABERTA', 'RESPONDIDA'],
      ['RESPONDIDA', 'AINDA_PRECISA_MELHORAR'],
      ['AINDA_PRECISA_MELHORAR', 'RESPONDIDA'],
      ['RESPONDIDA', 'RESOLVIDA'],
    ]);

    // GET ticket detail returns exact messages & history
    const detailRes = await app.inject({
      method: 'GET',
      url: `/api/sac/tickets/${ticketId}`,
      headers: { cookie: nathalyCookie },
    });
    expect(detailRes.statusCode).toBe(200);
    expect(detailRes.json<SacTicketDetailDto>()).toEqual(resolvedDetail);

    // Terminal status RESOLVIDA rejects status edits, messages, and respondent AI reply
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/sac/tickets/${ticketId}/status`,
          headers: { cookie: thiagoCookie },
          payload: { toStatus: 'CANCELADA' },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/sac/tickets/${ticketId}/messages`,
          headers: { cookie: nathalyCookie },
          payload: { body: 'Mais uma mensagem' },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/sac/tickets/${ticketId}/ai-reply`,
          headers: { cookie: nathalyCookie },
          payload: { tone: 'carinhosa' },
        })
      ).statusCode,
    ).toBe(400);
    // Role check still takes precedence over terminal status check
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/sac/tickets/${ticketId}/ai-reply`,
          headers: { cookie: thiagoCookie },
          payload: { tone: 'carinhosa' },
        })
      ).statusCode,
    ).toBe(403);

    await app.close();
  });

  it('aggregates improvementSummary accurately for view=my_improvements, view=mine_opened, and status filtering', async () => {
    const { app, login } = await setupSacTestApp();
    const thiagoCookie = await login('thiago', 'thiago-strong-password');
    const nathalyCookie = await login('nathaly', 'nathaly-strong-password');

    const open = async (
      cookie: string,
      overrides: Partial<typeof sampleTicketPayload>,
    ) => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/sac/tickets',
        headers: { cookie },
        payload: { ...sampleTicketPayload, ...overrides },
      });
      expect(res.statusCode).toBe(201);
      return res.json<SacTicketDetailDto>().ticket;
    };

    // Thiago opens 3 tickets against Nathaly:
    // - 2 pontualidade (1 ABERTA, 1 RESOLVIDA)
    // - 1 comunicacao (CANCELADA)
    await open(thiagoCookie, {
      category: 'pontualidade',
      summary: 'Atraso 1',
    });
    const toResolve = await open(thiagoCookie, {
      category: 'pontualidade',
      summary: 'Atraso 2',
    });
    await app.inject({
      method: 'POST',
      url: `/api/sac/tickets/${toResolve.id}/messages`,
      headers: { cookie: nathalyCookie },
      payload: { body: 'Resolvido!' },
    });
    await app.inject({
      method: 'PATCH',
      url: `/api/sac/tickets/${toResolve.id}/status`,
      headers: { cookie: thiagoCookie },
      payload: { toStatus: 'RESOLVIDA' },
    });
    const toCancel = await open(thiagoCookie, {
      category: 'comunicacao',
      summary: 'Mal entendido',
    });
    await app.inject({
      method: 'PATCH',
      url: `/api/sac/tickets/${toCancel.id}/status`,
      headers: { cookie: thiagoCookie },
      payload: { toStatus: 'CANCELADA' },
    });

    // Nathaly opens 1 ticket against Thiago:
    await open(nathalyCookie, {
      category: 'atencao_carinho',
      summary: 'Faltou cafuné',
    });

    const nathalyImprovementsRes = await app.inject({
      method: 'GET',
      url: '/api/sac/tickets?view=my_improvements',
      headers: { cookie: nathalyCookie },
    });
    expect(nathalyImprovementsRes.statusCode).toBe(200);
    const nathalyImprovements = nathalyImprovementsRes.json<{
      tickets: SacTicketDto[];
      improvementSummary: SacCategorySummary[];
    }>();
    expect(nathalyImprovements.tickets).toHaveLength(3);
    expect(
      nathalyImprovements.tickets.every(
        (t) => t.respondentUsername === 'nathaly',
      ),
    ).toBe(true);
    expect(nathalyImprovements.improvementSummary).toEqual([
      {
        category: 'pontualidade',
        total: 2,
        openCount: 1,
        resolvedCount: 1,
      },
      {
        category: 'comunicacao',
        total: 1,
        openCount: 0,
        resolvedCount: 0,
      },
    ]);

    // Status filter narrows tickets while keeping full improvementSummary for respondent
    const openOnlyRes = await app.inject({
      method: 'GET',
      url: '/api/sac/tickets?view=my_improvements&status=ABERTA',
      headers: { cookie: nathalyCookie },
    });
    expect(openOnlyRes.statusCode).toBe(200);
    const openOnly = openOnlyRes.json<{
      tickets: SacTicketDto[];
      improvementSummary: SacCategorySummary[];
    }>();
    expect(openOnly.tickets.map((t) => t.summary)).toEqual(['Atraso 1']);
    expect(openOnly.improvementSummary).toEqual(
      nathalyImprovements.improvementSummary,
    );

    // view=mine_opened for Nathaly returns only what Nathaly opened, with her own improvementSummary
    const nathalyOpenedRes = await app.inject({
      method: 'GET',
      url: '/api/sac/tickets?view=mine_opened',
      headers: { cookie: nathalyCookie },
    });
    expect(nathalyOpenedRes.statusCode).toBe(200);
    const nathalyOpened = nathalyOpenedRes.json<{
      tickets: SacTicketDto[];
      improvementSummary: SacCategorySummary[];
    }>();
    expect(nathalyOpened.tickets.map((t) => t.summary)).toEqual([
      'Faltou cafuné',
    ]);
    expect(nathalyOpened.improvementSummary).toEqual(
      nathalyImprovements.improvementSummary,
    );

    // view=all for Thiago sees all 4 tickets, with Thiago's received improvementSummary
    const allThiagoRes = await app.inject({
      method: 'GET',
      url: '/api/sac/tickets?view=all',
      headers: { cookie: thiagoCookie },
    });
    expect(allThiagoRes.statusCode).toBe(200);
    const allThiago = allThiagoRes.json<{
      tickets: SacTicketDto[];
      improvementSummary: SacCategorySummary[];
    }>();
    expect(allThiago.tickets).toHaveLength(4);
    expect(allThiago.improvementSummary).toEqual([
      {
        category: 'atencao_carinho',
        total: 1,
        openCount: 1,
        resolvedCount: 0,
      },
    ]);

    await app.close();
  });

  it('rate-limits AI endpoints per authenticated user', async () => {
    const { app, login } = await setupSacTestApp({
      aiRateLimit: { max: 2, timeWindow: '1 minute' },
    });
    const thiagoCookie = await login('thiago', 'thiago-strong-password');
    const nathalyCookie = await login('nathaly', 'nathaly-strong-password');

    // First two triage calls by Thiago succeed; third hits 429
    for (let i = 0; i < 2; i++) {
      const ok = await app.inject({
        method: 'POST',
        url: '/api/sac/triage',
        headers: { cookie: thiagoCookie },
        payload: { turns: [{ role: 'user', content: `Tentativa ${i}` }] },
      });
      expect(ok.statusCode).toBe(200);
    }
    const limitedTriage = await app.inject({
      method: 'POST',
      url: '/api/sac/triage',
      headers: { cookie: thiagoCookie },
      payload: { turns: [{ role: 'user', content: 'Excedeu' }] },
    });
    expect(limitedTriage.statusCode).toBe(429);

    // Nathaly has her own independent rate-limit bucket
    const nathalyOk = await app.inject({
      method: 'POST',
      url: '/api/sac/triage',
      headers: { cookie: nathalyCookie },
      payload: { turns: [{ role: 'user', content: 'Minha vez' }] },
    });
    expect(nathalyOk.statusCode).toBe(200);

    // Open ticket against Nathaly and verify ai-reply endpoint is also rate-limited per user
    const openRes = await app.inject({
      method: 'POST',
      url: '/api/sac/tickets',
      headers: { cookie: thiagoCookie },
      payload: sampleTicketPayload,
    });
    const ticketId = openRes.json<SacTicketDetailDto>().ticket.id;

    for (let i = 0; i < 2; i++) {
      const ok = await app.inject({
        method: 'POST',
        url: `/api/sac/tickets/${ticketId}/ai-reply`,
        headers: { cookie: nathalyCookie },
        payload: { tone: 'desculpas_pratico' },
      });
      expect(ok.statusCode).toBe(200);
    }
    const limitedReply = await app.inject({
      method: 'POST',
      url: `/api/sac/tickets/${ticketId}/ai-reply`,
      headers: { cookie: nathalyCookie },
      payload: { tone: 'desculpas_pratico' },
    });
    expect(limitedReply.statusCode).toBe(429);

    await app.close();
  });
});
