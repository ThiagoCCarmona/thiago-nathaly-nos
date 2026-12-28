import type { GeminiIdeaSuggestionDto, IdeaDto } from '@nos/shared';
import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { loadEnv } from '../config/env.js';
import { authPlugin } from '../plugins/auth.plugin.js';
import { authRoutes } from './auth.routes.js';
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
import { createIdeasService } from '../services/ideas.service.js';
import { createInMemoryIdeasRepository } from '../services/ideas.test-helpers.js';
import { ideasRoutes } from './ideas.routes.js';

function getSetCookies(header: string | string[] | undefined): string[] {
  if (!header) return [];
  return Array.isArray(header) ? header : [header];
}

function cookiePair(setCookie: string): string {
  return setCookie.split(';')[0] ?? setCookie;
}

function createMockGeminiService(overrides: Partial<GeminiService> = {}): GeminiService {
  const defaultSuggestion: GeminiIdeaSuggestionDto = {
    title: 'Sugestão Especial',
    notes: 'Ótima opção para vocês',
    neighborhood: 'Pinheiros',
    budgetTier: '$$',
    tags: ['romântico'],
    url: 'https://exemplo.com/sugestao',
    sources: [{ title: 'Fonte', url: 'https://exemplo.com/fonte' }],
  };

  return {
    isConfigured: vi.fn(() => true),
    generateFoodSuggestions: vi.fn(async () => ({
      suggestions: [defaultSuggestion],
      groundingSources: [{ title: 'Guia Local', url: 'https://guia.exemplo.com' }],
    })),
    generateDateSuggestions: vi.fn(async () => [defaultSuggestion]),
    generateGiftSuggestions: vi.fn(async () => [defaultSuggestion]),
    runSacTriageTurn: vi.fn(),
    generateSacReplyDrafts: vi.fn(),
    ...overrides,
  };
}

async function setupIdeasTestApp(options: {
  regionCity?: string | null;
  geminiService?: GeminiService;
  randomFn?: () => number;
  generateRateLimit?: { max: number; timeWindow: string | number };
} = {}) {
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

  let currentRegionCity: string | null =
    options.regionCity !== undefined ? options.regionCity : 'Curitiba - PR';
  const geminiService = options.geminiService ?? createMockGeminiService();
  const ideasRepo = createInMemoryIdeasRepository({
    getUsers: () => authRepo.getUsers(),
  });
  const ideasService = createIdeasService(ideasRepo, {
    geminiService,
    getRegionCity: async () => currentRegionCity,
    randomFn: options.randomFn,
  });

  const app = Fastify({ logger: false });
  await app.register(authPlugin, { env, authService });
  await app.register(authRoutes, { env, authService });
  await app.register(ideasRoutes, {
    ideasService,
    generateRateLimit: options.generateRateLimit,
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
    ideasService,
    geminiService,
    setRegionCity: (city: string | null) => {
      currentRegionCity = city;
    },
  };
}

describe('Ideas routes (/api/ideas/*)', () => {
  it('returns 401 on all /api/ideas/* endpoints when unauthenticated', async () => {
    const { app } = await setupIdeasTestApp();
    const fakeId = '00000000-0000-4000-8000-000000000001';

    const requests = [
      app.inject({ method: 'GET', url: '/api/ideas' }),
      app.inject({
        method: 'POST',
        url: '/api/ideas',
        payload: { category: 'date', title: 'Cinema' },
      }),
      app.inject({
        method: 'PATCH',
        url: `/api/ideas/${fakeId}`,
        payload: { status: 'done' },
      }),
      app.inject({ method: 'DELETE', url: `/api/ideas/${fakeId}` }),
      app.inject({
        method: 'POST',
        url: '/api/ideas/randomize',
        payload: { categories: ['date'] },
      }),
      app.inject({
        method: 'POST',
        url: '/api/ideas/generate',
        payload: { category: 'date' },
      }),
    ];

    const responses = await Promise.all(requests);
    for (const res of responses) {
      expect(res.statusCode).toBe(401);
    }

    await app.close();
  });

  it('enforces Secret Gift isolation across listing, updates, deletes, randomize, and Gemini gift prompts', async () => {
    const generateGiftSuggestions = vi.fn<GeminiService['generateGiftSuggestions']>(
      async () => [],
    );
    const geminiService = createMockGeminiService({ generateGiftSuggestions });
    const { app, login, authRepo, ideasService } = await setupIdeasTestApp({
      geminiService,
    });

    const thiagoCookie = await login('thiago', 'thiago-strong-password');
    const nathalyCookie = await login('nathaly', 'nathaly-strong-password');
    const users = authRepo.getUsers();
    const thiagoUser = users.find((u) => u.username === 'thiago')!;
    const nathalyUser = users.find((u) => u.username === 'nathaly')!;

    // Thiago creates a secret gift for Nathaly
    const secretRes = await app.inject({
      method: 'POST',
      url: '/api/ideas',
      headers: { cookie: thiagoCookie },
      payload: {
        category: 'gift',
        title: 'Anel Surpresa Ultra Secreto',
        tags: ['segredo-thiago'],
        isSecret: true,
        targetUsername: 'nathaly',
      },
    });
    expect(secretRes.statusCode).toBe(201);
    const secretIdea = secretRes.json<IdeaDto>();
    expect(secretIdea.isSecret).toBe(true);

    // Thiago creates a shared wishlist gift
    const publicThiagoGiftRes = await app.inject({
      method: 'POST',
      url: '/api/ideas',
      headers: { cookie: thiagoCookie },
      payload: {
        category: 'gift',
        title: 'Livro de Café',
        tags: ['café'],
        isSecret: false,
        targetUsername: 'thiago',
      },
    });
    expect(publicThiagoGiftRes.statusCode).toBe(201);
    const publicThiagoGift = publicThiagoGiftRes.json<IdeaDto>();

    // Nathaly creates her own secret gift for Thiago (must also stay out of AI prompts)
    const nathalySecretRes = await app.inject({
      method: 'POST',
      url: '/api/ideas',
      headers: { cookie: nathalyCookie },
      payload: {
        category: 'gift',
        title: 'Relógio Secreto da Nathaly',
        tags: ['segredo-nathaly'],
        isSecret: true,
        targetUsername: 'thiago',
      },
    });
    expect(nathalySecretRes.statusCode).toBe(201);

    // Thiago sees his secret gift in secretOnly query
    const thiagoSecretList = await app.inject({
      method: 'GET',
      url: '/api/ideas?category=gift&secretOnly=true',
      headers: { cookie: thiagoCookie },
    });
    expect(thiagoSecretList.statusCode).toBe(200);
    expect(
      thiagoSecretList.json<{ ideas: IdeaDto[] }>().ideas.map((i) => i.title),
    ).toEqual(['Anel Surpresa Ultra Secreto']);

    // Nathaly does NOT see Thiago's secret gift with or without secretOnly
    const nathalyAll = await app.inject({
      method: 'GET',
      url: '/api/ideas',
      headers: { cookie: nathalyCookie },
    });
    expect(nathalyAll.statusCode).toBe(200);
    expect(
      nathalyAll.json<{ ideas: IdeaDto[] }>().ideas.map((i) => i.title),
    ).not.toContain('Anel Surpresa Ultra Secreto');

    const nathalySecretFalseList = await app.inject({
      method: 'GET',
      url: '/api/ideas?category=gift&secretOnly=false',
      headers: { cookie: nathalyCookie },
    });
    expect(nathalySecretFalseList.statusCode).toBe(200);
    expect(
      nathalySecretFalseList
        .json<{ ideas: IdeaDto[] }>()
        .ideas.map((i) => i.title),
    ).toContain('Livro de Café');
    expect(
      nathalySecretFalseList
        .json<{ ideas: IdeaDto[] }>()
        .ideas.map((i) => i.title),
    ).not.toContain('Anel Surpresa Ultra Secreto');

    const nathalySecretList = await app.inject({
      method: 'GET',
      url: '/api/ideas?category=gift&secretOnly=true',
      headers: { cookie: nathalyCookie },
    });
    expect(nathalySecretList.statusCode).toBe(200);
    expect(
      nathalySecretList.json<{ ideas: IdeaDto[] }>().ideas.map((i) => i.title),
    ).toEqual(['Relógio Secreto da Nathaly']);

    // Direct lookup helper respects visibility
    expect(
      await ideasService.findAccessibleIdeaById(secretIdea.id, thiagoUser.id),
    ).not.toBeNull();
    expect(
      await ideasService.findAccessibleIdeaById(secretIdea.id, nathalyUser.id),
    ).toBeNull();

    // Nathaly receives 404 on PATCH and DELETE of Thiago's secret gift
    const patchSecret = await app.inject({
      method: 'PATCH',
      url: `/api/ideas/${secretIdea.id}`,
      headers: { cookie: nathalyCookie },
      payload: { title: 'Tentativa' },
    });
    expect(patchSecret.statusCode).toBe(404);

    const deleteSecret = await app.inject({
      method: 'DELETE',
      url: `/api/ideas/${secretIdea.id}`,
      headers: { cookie: nathalyCookie },
    });
    expect(deleteSecret.statusCode).toBe(404);

    // Nathaly cannot privatize Thiago's shared wishlist gift
    const privatizePartnerGift = await app.inject({
      method: 'PATCH',
      url: `/api/ideas/${publicThiagoGift.id}`,
      headers: { cookie: nathalyCookie },
      payload: { isSecret: true },
    });
    expect(privatizePartnerGift.statusCode).toBe(403);

    // Thiago cannot turn his secret gift into a 'date'
    const changeSecretCategory = await app.inject({
      method: 'PATCH',
      url: `/api/ideas/${secretIdea.id}`,
      headers: { cookie: thiagoCookie },
      payload: { category: 'date' },
    });
    expect(changeSecretCategory.statusCode).toBe(400);

    // Randomizer never returns gifts or secret items
    const randRes = await app.inject({
      method: 'POST',
      url: '/api/ideas/randomize',
      headers: { cookie: thiagoCookie },
      payload: { categories: ['date', 'food'], onlyPending: false },
    });
    expect(randRes.statusCode).toBe(200);
    expect(randRes.json<{ selected: IdeaDto | null; poolCount: number }>()).toEqual({
      selected: null,
      poolCount: 0,
    });

    // Generating gift suggestions passes ONLY non-secret wishlist titles and tags
    const genRes = await app.inject({
      method: 'POST',
      url: '/api/ideas/generate',
      headers: { cookie: nathalyCookie },
      payload: { category: 'gift', targetUsername: 'thiago' },
    });
    expect(genRes.statusCode).toBe(200);
    expect(generateGiftSuggestions).toHaveBeenCalledTimes(1);
    const giftCall = generateGiftSuggestions.mock.calls[0]?.[0];
    expect(giftCall?.targetDisplayName).toBe('Thiago');
    expect(giftCall?.targetWishlistTitles).toEqual(['Livro de Café']);
    expect(giftCall?.sharedLikesTags).toEqual(['café']);
    expect(giftCall?.targetWishlistTitles).not.toContain('Anel Surpresa Ultra Secreto');
    expect(giftCall?.targetWishlistTitles).not.toContain('Relógio Secreto da Nathaly');
    expect(giftCall?.sharedLikesTags).not.toContain('segredo-thiago');
    expect(giftCall?.sharedLikesTags).not.toContain('segredo-nathaly');

    await app.close();
  });

  it('rejects isSecret: true on non-gift ideas during create and update', async () => {
    const { app, login } = await setupIdeasTestApp();
    const thiagoCookie = await login('thiago', 'thiago-strong-password');

    for (const category of ['date', 'food'] as const) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/ideas',
        headers: { cookie: thiagoCookie },
        payload: { category, title: 'Ideia Secreta Inválida', isSecret: true },
      });
      expect(res.statusCode).toBe(400);
    }

    const badUrlRes = await app.inject({
      method: 'POST',
      url: '/api/ideas',
      headers: { cookie: thiagoCookie },
      payload: {
        category: 'date',
        title: 'Link Suspeito',
        url: 'javascript:alert(1)',
      },
    });
    expect(badUrlRes.statusCode).toBe(400);

    const validDateRes = await app.inject({
      method: 'POST',
      url: '/api/ideas',
      headers: { cookie: thiagoCookie },
      payload: { category: 'date', title: 'Boliche', isSecret: false },
    });
    expect(validDateRes.statusCode).toBe(201);
    const dateIdea = validDateRes.json<IdeaDto>();

    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/ideas/${dateIdea.id}`,
      headers: { cookie: thiagoCookie },
      payload: { isSecret: true },
    });
    expect(patchRes.statusCode).toBe(400);

    await app.close();
  });

  it('filters randomize by categories, budgetTier, onlyPending, and avoids excludeId when poolCount > 1', async () => {
    const { app, login } = await setupIdeasTestApp({
      randomFn: () => 0,
    });
    const thiagoCookie = await login('thiago', 'thiago-strong-password');

    const create = async (payload: Record<string, unknown>) => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/ideas',
        headers: { cookie: thiagoCookie },
        payload,
      });
      expect(res.statusCode).toBe(201);
      return res.json<IdeaDto>();
    };

    const foodA = await create({ category: 'food', title: 'Ramen A', budgetTier: '$$' });
    const foodB = await create({ category: 'food', title: 'Ramen B', budgetTier: '$$' });
    const doneFood = await create({ category: 'food', title: 'Ramen Done', budgetTier: '$$' });
    await app.inject({
      method: 'PATCH',
      url: `/api/ideas/${doneFood.id}`,
      headers: { cookie: thiagoCookie },
      payload: { status: 'done' },
    });
    const cheapDate = await create({ category: 'date', title: 'Parque', budgetTier: '$' });
    await create({ category: 'gift', title: 'Presente Ignorado', budgetTier: '$$' });

    const first = await app.inject({
      method: 'POST',
      url: '/api/ideas/randomize',
      headers: { cookie: thiagoCookie },
      payload: { categories: ['food'], budgetTier: '$$', onlyPending: true },
    });
    expect(first.statusCode).toBe(200);
    const firstBody = first.json<{ selected: IdeaDto | null; poolCount: number }>();
    expect(firstBody.poolCount).toBe(2);
    expect([foodA.id, foodB.id]).toContain(firstBody.selected?.id);

    const second = await app.inject({
      method: 'POST',
      url: '/api/ideas/randomize',
      headers: { cookie: thiagoCookie },
      payload: {
        categories: ['food'],
        budgetTier: '$$',
        onlyPending: true,
        excludeId: firstBody.selected!.id,
      },
    });
    expect(second.statusCode).toBe(200);
    const secondBody = second.json<{ selected: IdeaDto | null; poolCount: number }>();
    expect(secondBody.poolCount).toBe(2);
    expect(secondBody.selected?.id).not.toBe(firstBody.selected!.id);

    // When poolCount === 1, excludeId does not force null
    const single = await app.inject({
      method: 'POST',
      url: '/api/ideas/randomize',
      headers: { cookie: thiagoCookie },
      payload: {
        categories: ['date'],
        budgetTier: '$',
        onlyPending: true,
        excludeId: cheapDate.id,
      },
    });
    expect(single.statusCode).toBe(200);
    const singleBody = single.json<{ selected: IdeaDto | null; poolCount: number }>();
    expect(singleBody.poolCount).toBe(1);
    expect(singleBody.selected?.id).toBe(cheapDate.id);

    await app.close();
  });

  it('requires regionCity for food generation, returns grounded output when configured, and maps Gemini errors to 503', async () => {
    const geminiService = createMockGeminiService();
    const { app, login, setRegionCity } = await setupIdeasTestApp({
      regionCity: null,
      geminiService,
      generateRateLimit: { max: 4, timeWindow: '1 minute' },
    });
    const thiagoCookie = await login('thiago', 'thiago-strong-password');

    const missingCityRes = await app.inject({
      method: 'POST',
      url: '/api/ideas/generate',
      headers: { cookie: thiagoCookie },
      payload: { category: 'food', cuisine: 'Japonesa' },
    });
    expect(missingCityRes.statusCode).toBe(400);
    expect(missingCityRes.json<{ error: string }>().error).toContain('cidade');
    expect(geminiService.generateFoodSuggestions).not.toHaveBeenCalled();

    setRegionCity('Florianópolis - SC');
    const okRes = await app.inject({
      method: 'POST',
      url: '/api/ideas/generate',
      headers: { cookie: thiagoCookie },
      payload: { category: 'food', cuisine: 'Japonesa' },
    });
    expect(okRes.statusCode).toBe(200);
    expect(okRes.json()).toMatchObject({
      category: 'food',
      regionCityUsed: 'Florianópolis - SC',
      groundingSources: [{ title: 'Guia Local', url: 'https://guia.exemplo.com' }],
    });

    vi.mocked(geminiService.generateDateSuggestions).mockRejectedValueOnce(
      new GeminiConfigError('Gemini não configurado'),
    );
    const unconfiguredRes = await app.inject({
      method: 'POST',
      url: '/api/ideas/generate',
      headers: { cookie: thiagoCookie },
      payload: { category: 'date' },
    });
    expect(unconfiguredRes.statusCode).toBe(503);

    vi.mocked(geminiService.generateDateSuggestions).mockRejectedValueOnce(
      new GeminiUnavailableError('Gemini indisponível'),
    );
    const unavailableRes = await app.inject({
      method: 'POST',
      url: '/api/ideas/generate',
      headers: { cookie: thiagoCookie },
      payload: { category: 'date' },
    });
    expect(unavailableRes.statusCode).toBe(503);

    // 5th request within window hits rate limit
    const rateLimitedRes = await app.inject({
      method: 'POST',
      url: '/api/ideas/generate',
      headers: { cookie: thiagoCookie },
      payload: { category: 'date' },
    });
    expect(rateLimitedRes.statusCode).toBe(429);

    await app.close();
  });
});
