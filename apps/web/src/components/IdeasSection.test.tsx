import type {
  GeminiIdeaSuggestionDto,
  GroundingSource,
  IdeaDto,
} from '@nos/shared';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../context/AuthContext';
import { IdeasSection } from './IdeasSection';

const thiagoUser = {
  id: 'u-thiago',
  username: 'thiago' as const,
  displayName: 'Thiago',
};

const dateIdea: IdeaDto = {
  id: 'idea-date-1',
  ownerUserId: 'u-thiago',
  ownerUsername: 'thiago',
  category: 'date',
  title: 'Piquenique no pôr do sol',
  notes: 'Levar queijo, frutas e manta.',
  neighborhood: 'Ibirapuera',
  budgetTier: '$',
  tags: ['ar livre', 'calmo'],
  url: 'https://example.com/piquenique',
  isSecret: false,
  status: 'pending',
  targetUsername: null,
  source: 'manual',
  createdAt: '2026-12-20T12:00:00.000Z',
  updatedAt: '2026-12-20T12:00:00.000Z',
};

const foodIdea: IdeaDto = {
  id: 'idea-food-1',
  ownerUserId: 'u-nathaly',
  ownerUsername: 'nathaly',
  category: 'food',
  title: 'Lamen artesanal',
  notes: 'Ir cedo para evitar fila.',
  neighborhood: 'Liberdade',
  budgetTier: '$$',
  tags: ['japonês'],
  url: null,
  isSecret: false,
  status: 'pending',
  targetUsername: null,
  source: 'manual',
  createdAt: '2026-12-21T12:00:00.000Z',
  updatedAt: '2026-12-21T12:00:00.000Z',
};

const secretGiftIdea: IdeaDto = {
  id: 'idea-gift-secret-1',
  ownerUserId: 'u-thiago',
  ownerUsername: 'thiago',
  category: 'gift',
  title: 'Colar com pingente de lua',
  notes: 'Ela comentou em outubro.',
  neighborhood: null,
  budgetTier: '$$$',
  tags: ['surpresa'],
  url: 'https://example.com/colar',
  isSecret: true,
  status: 'pending',
  targetUsername: 'nathaly',
  source: 'manual',
  createdAt: '2026-12-22T12:00:00.000Z',
  updatedAt: '2026-12-22T12:00:00.000Z',
};

const foodSuggestion: GeminiIdeaSuggestionDto = {
  title: 'Trattoria Villa Bela',
  notes: 'Massa fresca e ambiente à luz de velas.',
  neighborhood: 'Pinheiros',
  budgetTier: '$$',
  tags: ['italiano', 'romântico'],
  url: 'https://example.com/villa-bela',
  mapsUrl: 'https://www.google.com/maps/place/Trattoria+Villa+Bela',
  sources: [
    { title: 'Guia Pinheiros', url: 'https://example.com/guia-pinheiros' },
  ],
};

const groundingSources: GroundingSource[] = [
  { title: 'Mapa Gastronômico SP', url: 'https://example.com/mapa-sp' },
];

const giftSuggestion: GeminiIdeaSuggestionDto = {
  title: 'Kindle Paperwhite',
  notes: 'Ótimo para leituras antes de dormir.',
  neighborhood: null,
  budgetTier: '$$$',
  tags: ['leitura', 'tech'],
  url: 'https://example.com/kindle',
  mapsUrl: null,
  sources: [],
};

function renderIdeas(initialSub?: string | null) {
  return render(
    <MemoryRouter initialEntries={['/app/nos?tab=ideias']}>
      <AuthProvider>
        <IdeasSection initialSub={initialSub} />
      </AuthProvider>
    </MemoryRouter>,
  );
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('IdeasSection', () => {
  it('loads ideas, creates a Date and a Secret Gift, and deletes with inline confirm', async () => {
    const store: IdeaDto[] = [dateIdea, foodIdea];
    const confirmSpy = vi.spyOn(window, 'confirm');

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const rawUrl = typeof input === 'string' ? input : input.toString();
        const url = new URL(rawUrl, 'http://localhost');
        const method = init?.method ?? 'GET';

        if (url.pathname === '/api/auth/me') {
          return jsonResponse({ user: thiagoUser });
        }
        if (url.pathname === '/api/ideas' && method === 'GET') {
          const category = url.searchParams.get('category');
          const secretOnly = url.searchParams.get('secretOnly') === 'true';
          const targetUsername = url.searchParams.get('targetUsername');
          const filtered = store.filter((item) => {
            if (category && item.category !== category) return false;
            if (secretOnly && !item.isSecret) return false;
            if (targetUsername && item.targetUsername !== targetUsername) {
              return false;
            }
            return true;
          });
          return jsonResponse({ ideas: filtered });
        }
        if (url.pathname === '/api/ideas' && method === 'POST') {
          const body = JSON.parse(String(init?.body ?? '{}')) as {
            category: IdeaDto['category'];
            title: string;
            notes?: string | null;
            neighborhood?: string | null;
            budgetTier?: IdeaDto['budgetTier'];
            tags?: string[];
            url?: string | null;
            isSecret?: boolean;
            targetUsername?: IdeaDto['targetUsername'];
            source?: IdeaDto['source'];
          };
          const created: IdeaDto = {
            id: `idea-created-${store.length + 1}`,
            ownerUserId: thiagoUser.id,
            ownerUsername: thiagoUser.username,
            category: body.category,
            title: body.title,
            notes: body.notes ?? null,
            neighborhood: body.neighborhood ?? null,
            budgetTier: body.budgetTier ?? null,
            tags: body.tags ?? [],
            url: body.url ?? null,
            isSecret: body.isSecret ?? false,
            status: 'pending',
            targetUsername: body.targetUsername ?? null,
            source: body.source ?? 'manual',
            createdAt: '2026-12-28T12:00:00.000Z',
            updatedAt: '2026-12-28T12:00:00.000Z',
          };
          store.unshift(created);
          return jsonResponse(created, 201);
        }
        if (url.pathname === `/api/ideas/${dateIdea.id}` && method === 'DELETE') {
          const idx = store.findIndex((item) => item.id === dateIdea.id);
          if (idx >= 0) store.splice(idx, 1);
          return jsonResponse({ ok: true });
        }
        return new Response(null, { status: 404 });
      });

    const user = userEvent.setup();
    renderIdeas('dates');

    expect(
      await screen.findByText('Piquenique no pôr do sol'),
    ).toBeInTheDocument();

    // Verify safe link attributes on existing date idea
    const existingCard = screen
      .getByText('Piquenique no pôr do sol')
      .closest('article') as HTMLElement;
    const link = within(existingCard).getByRole('link', { name: /abrir link/i });
    expect(link).toHaveAttribute('href', 'https://example.com/piquenique');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');

    // Create a new Date
    await user.click(screen.getByRole('button', { name: /nova ideia/i }));
    await user.type(screen.getByLabelText(/^título$/i), 'Cinema ao ar livre');
    await user.type(screen.getByLabelText(/bairro \/ região/i), 'Vila Madalena');
    await user.click(screen.getByRole('button', { name: /salvar ideia/i }));

    expect(await screen.findByText('Cinema ao ar livre')).toBeInTheDocument();

    // Delete original Date via inline confirm (no window.confirm)
    await user.click(
      within(existingCard).getByRole('button', {
        name: /excluir ideia piquenique no pôr do sol/i,
      }),
    );
    const confirmGroup = screen.getByRole('group', {
      name: /confirmar exclusão da ideia/i,
    });
    await user.click(within(confirmGroup).getByRole('button', { name: 'Confirmar' }));

    await waitFor(() => {
      expect(
        screen.queryByText('Piquenique no pôr do sol'),
      ).not.toBeInTheDocument();
    });
    expect(confirmSpy).not.toHaveBeenCalled();

    // Switch to Presentes & create a Secret Gift
    await user.click(screen.getByRole('button', { name: /^presentes$/i }));
    await user.click(screen.getByRole('button', { name: /nova ideia/i }));

    const createRegion = screen.getByRole('region', { name: /nova ideia/i });
    await user.type(within(createRegion).getByLabelText(/^título$/i), 'Perfume floral');
    await user.selectOptions(within(createRegion).getByLabelText(/para quem/i), 'nathaly');
    await user.click(within(createRegion).getByRole('button', { name: /modo secreto/i }));
    await user.click(within(createRegion).getByRole('button', { name: /salvar ideia/i }));

    expect(await screen.findByText('Perfume floral')).toBeInTheDocument();
    const secretCard = screen
      .getByText('Perfume floral')
      .closest('article') as HTMLElement;
    expect(within(secretCard).getByText('Só você vê')).toBeInTheDocument();
    expect(
      within(secretCard).queryByRole('link', { name: /agendar/i }),
    ).not.toBeInTheDocument();

    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/ideas',
      expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining('"isSecret":true'),
      }),
    );
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/ideas',
      expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining('"category":"gift"'),
      }),
    );
  });

  it('runs Sorteador and shows drawn idea with "Marcar na Agenda" link', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const rawUrl = typeof input === 'string' ? input : input.toString();
        const url = new URL(rawUrl, 'http://localhost');
        const method = init?.method ?? 'GET';

        if (url.pathname === '/api/auth/me') {
          return jsonResponse({ user: thiagoUser });
        }
        if (url.pathname === '/api/ideas' && method === 'GET') {
          return jsonResponse({ ideas: [dateIdea] });
        }
        if (url.pathname === '/api/ideas/randomize' && method === 'POST') {
          return jsonResponse({ selected: foodIdea, poolCount: 4 });
        }
        return new Response(null, { status: 404 });
      });

    const user = userEvent.setup();
    renderIdeas('dates');
    await screen.findByText('Piquenique no pôr do sol');

    await user.click(screen.getByRole('button', { name: /sortear/i }));
    const panel = screen.getByRole('region', { name: /o que vamos fazer hoje/i });
    await user.click(
      within(panel).getByRole('button', { name: /sortear ideia/i }),
    );

    expect(
      await within(panel).findByText('Lamen artesanal'),
    ).toBeInTheDocument();
    const drawnCard = within(panel)
      .getByText('Lamen artesanal')
      .closest('div.nos-reveal-pop') as HTMLElement | null;
    expect(drawnCard).not.toBeNull();
    expect(drawnCard?.className).toMatch(/motion-reduce:animate-none/);
    expect(within(panel).getByText(/4 ideias/i)).toBeInTheDocument();

    const scheduleLink = within(panel).getByRole('link', {
      name: /marcar na agenda/i,
    });
    expect(scheduleLink).toHaveAttribute(
      'href',
      `/app/hub/agenda?ideaId=${encodeURIComponent(foodIdea.id)}&ideaTitle=${encodeURIComponent(foodIdea.title)}`,
    );

    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/ideas/randomize',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          categories: ['date', 'food'],
          onlyPending: true,
        }),
      }),
    );
  });

  it('generates Gemini Food ideas with grounded source links and saves with 1 tap (source: gemini)', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const rawUrl = typeof input === 'string' ? input : input.toString();
        const url = new URL(rawUrl, 'http://localhost');
        const method = init?.method ?? 'GET';

        if (url.pathname === '/api/auth/me') {
          return jsonResponse({ user: thiagoUser });
        }
        if (url.pathname === '/api/ideas' && method === 'GET') {
          return jsonResponse({ ideas: [foodIdea] });
        }
        if (url.pathname === '/api/ideas/generate' && method === 'POST') {
          return jsonResponse({
            category: 'food',
            suggestions: [foodSuggestion],
            groundingSources,
            regionCityUsed: 'São Paulo, SP',
          });
        }
        if (url.pathname === '/api/ideas' && method === 'POST') {
          const body = JSON.parse(String(init?.body ?? '{}')) as Record<
            string,
            unknown
          >;
          return jsonResponse(
            {
              ...foodIdea,
              id: 'idea-gemini-food-1',
              title: String(body.title),
              notes: (body.notes as string | null) ?? null,
              neighborhood: (body.neighborhood as string | null) ?? null,
              budgetTier: (body.budgetTier as IdeaDto['budgetTier']) ?? null,
              tags: (body.tags as string[]) ?? [],
              url: (body.url as string | null) ?? null,
              source: 'gemini',
            },
            201,
          );
        }
        return new Response(null, { status: 404 });
      });

    const user = userEvent.setup();
    renderIdeas('lugares');
    await screen.findByText('Lamen artesanal');

    await user.click(screen.getByRole('button', { name: /gerar com ia/i }));
    const genPanel = screen.getByRole('region', { name: /gerador gemini/i });

    await user.type(within(genPanel).getByLabelText(/culinária/i), 'Italiana');
    await user.click(
      within(genPanel).getByRole('button', { name: /gerar sugestões/i }),
    );

    expect(
      await within(genPanel).findByText('Trattoria Villa Bela'),
    ).toBeInTheDocument();
    expect(within(genPanel).getByText(/são paulo, sp/i)).toBeInTheDocument();

    const mapsProfileLink = within(genPanel).getByRole('link', {
      name: /abrir no google maps/i,
    });
    expect(mapsProfileLink).toHaveAttribute(
      'href',
      'https://www.google.com/maps/place/Trattoria+Villa+Bela',
    );
    expect(mapsProfileLink).toHaveAttribute('rel', 'noopener noreferrer');

    const sourceLink = within(genPanel).getByRole('link', {
      name: /guia pinheiros/i,
    });
    expect(sourceLink).toHaveAttribute('href', 'https://example.com/guia-pinheiros');
    expect(sourceLink).toHaveAttribute('rel', 'noopener noreferrer');

    const mapSourceLink = within(genPanel).getByRole('link', {
      name: /mapa gastronômico sp/i,
    });
    expect(mapSourceLink).toHaveAttribute('href', 'https://example.com/mapa-sp');

    await user.click(
      within(genPanel).getByRole('button', { name: /salvar na lista/i }),
    );

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/ideas',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining(
            '"url":"https://www.google.com/maps/place/Trattoria+Villa+Bela"',
          ),
        }),
      );
    });
    expect(
      await within(genPanel).findByRole('button', { name: /salvo/i }),
    ).toBeDisabled();
  });

  it('generates Gemini Gift ideas and saves directly into Secret Mode', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const rawUrl = typeof input === 'string' ? input : input.toString();
        const url = new URL(rawUrl, 'http://localhost');
        const method = init?.method ?? 'GET';

        if (url.pathname === '/api/auth/me') {
          return jsonResponse({ user: thiagoUser });
        }
        if (url.pathname === '/api/ideas' && method === 'GET') {
          return jsonResponse({ ideas: [secretGiftIdea] });
        }
        if (url.pathname === '/api/ideas/generate' && method === 'POST') {
          return jsonResponse({
            category: 'gift',
            suggestions: [giftSuggestion],
            groundingSources: [],
            regionCityUsed: null,
          });
        }
        if (url.pathname === '/api/ideas' && method === 'POST') {
          const body = JSON.parse(String(init?.body ?? '{}')) as Record<
            string,
            unknown
          >;
          return jsonResponse(
            {
              ...secretGiftIdea,
              id: 'idea-gemini-gift-1',
              title: String(body.title),
              isSecret: Boolean(body.isSecret),
              targetUsername:
                (body.targetUsername as IdeaDto['targetUsername']) ?? 'nathaly',
              source: 'gemini',
            },
            201,
          );
        }
        return new Response(null, { status: 404 });
      });

    const user = userEvent.setup();
    renderIdeas('presentes');
    await screen.findByText('Colar com pingente de lua');

    await user.click(screen.getByRole('button', { name: /gerar com ia/i }));
    const genPanel = screen.getByRole('region', { name: /gerador gemini/i });

    await user.click(
      within(genPanel).getByRole('button', { name: /gerar sugestões/i }),
    );
    expect(
      await within(genPanel).findByText('Kindle Paperwhite'),
    ).toBeInTheDocument();

    await user.click(
      within(genPanel).getByRole('button', {
        name: /salvar no modo secreto/i,
      }),
    );

    await waitFor(() => {
      const postCall = fetchSpy.mock.calls.find(([input, init]) => {
        const u = typeof input === 'string' ? input : input.toString();
        return u === '/api/ideas' && init?.method === 'POST';
      });
      expect(postCall).toBeDefined();
      const parsed = JSON.parse(String(postCall?.[1]?.body ?? '{}'));
      expect(parsed).toMatchObject({
        category: 'gift',
        title: 'Kindle Paperwhite',
        isSecret: true,
        targetUsername: 'nathaly',
        source: 'gemini',
      });
    });
  });

  it('suppresses empty state on initial fetch error and retries cleanly', async () => {
    let attempts = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const rawUrl = typeof input === 'string' ? input : input.toString();
      const url = new URL(rawUrl, 'http://localhost');
      if (url.pathname === '/api/auth/me') {
        return jsonResponse({ user: thiagoUser });
      }
      if (url.pathname === '/api/ideas') {
        attempts += 1;
        if (attempts === 1) {
          return jsonResponse({ error: 'Falha ao carregar ideias' }, 500);
        }
        return jsonResponse({ ideas: [dateIdea] });
      }
      return new Response(null, { status: 404 });
    });

    const user = userEvent.setup();
    renderIdeas('dates');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Falha ao carregar ideias');
    expect(alert.className).not.toMatch(/pink/i);
    expect(
      screen.queryByText(/nenhuma ideia cadastrada/i),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(
      await screen.findByText('Piquenique no pôr do sol'),
    ).toBeInTheDocument();
  });

  it('shows neutral role="alert" on Gemini 503 without clearing filters', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const rawUrl = typeof input === 'string' ? input : input.toString();
      const url = new URL(rawUrl, 'http://localhost');
      const method = init?.method ?? 'GET';
      if (url.pathname === '/api/auth/me') {
        return jsonResponse({ user: thiagoUser });
      }
      if (url.pathname === '/api/ideas' && method === 'GET') {
        return jsonResponse({ ideas: [foodIdea] });
      }
      if (url.pathname === '/api/ideas/generate' && method === 'POST') {
        return jsonResponse(
          { error: 'Gemini indisponível no momento' },
          503,
        );
      }
      return new Response(null, { status: 404 });
    });

    const user = userEvent.setup();
    renderIdeas('lugares');
    await screen.findByText('Lamen artesanal');

    await user.click(screen.getByRole('button', { name: /gerar com ia/i }));
    const genPanel = screen.getByRole('region', { name: /gerador gemini/i });

    const cuisineInput = within(genPanel).getByLabelText(/culinária/i);
    const occasionInput = within(genPanel).getByLabelText(/ocasião/i);
    await user.type(cuisineInput, 'Japonês');
    await user.type(occasionInput, 'Aniversário de namoro');
    await user.selectOptions(within(genPanel).getByLabelText(/orçamento/i), '$$$');

    await user.click(
      within(genPanel).getByRole('button', { name: /gerar sugestões/i }),
    );

    const alert = await within(genPanel).findByRole('alert');
    expect(alert).toHaveTextContent('Gemini indisponível no momento');
    expect(alert.className).not.toMatch(/pink/i);

    expect(cuisineInput).toHaveValue('Japonês');
    expect(occasionInput).toHaveValue('Aniversário de namoro');
    expect(within(genPanel).getByLabelText(/orçamento/i)).toHaveValue('$$$');
  });

  it('never renders unsafe javascript: URLs as anchor links', async () => {
    const unsafeIdea: IdeaDto = {
      ...dateIdea,
      id: 'idea-unsafe',
      url: 'javascript:alert(1)',
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const rawUrl = typeof input === 'string' ? input : input.toString();
      const url = new URL(rawUrl, 'http://localhost');
      if (url.pathname === '/api/auth/me') {
        return jsonResponse({ user: thiagoUser });
      }
      if (url.pathname === '/api/ideas') {
        return jsonResponse({ ideas: [unsafeIdea] });
      }
      return new Response(null, { status: 404 });
    });

    renderIdeas('dates');
    await screen.findByText('Piquenique no pôr do sol');
    expect(
      screen.queryByRole('link', { name: /abrir link/i }),
    ).not.toBeInTheDocument();
  });

  it('shows "Salvo na lista" when saving a Gemini gift suggestion as non-secret', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const rawUrl = typeof input === 'string' ? input : input.toString();
      const url = new URL(rawUrl, 'http://localhost');
      const method = init?.method ?? 'GET';
      if (url.pathname === '/api/auth/me') {
        return jsonResponse({ user: thiagoUser });
      }
      if (url.pathname === '/api/ideas' && method === 'GET') {
        return jsonResponse({ ideas: [secretGiftIdea] });
      }
      if (url.pathname === '/api/ideas/generate' && method === 'POST') {
        return jsonResponse({
          category: 'gift',
          suggestions: [giftSuggestion],
          groundingSources: [],
          regionCityUsed: null,
        });
      }
      if (url.pathname === '/api/ideas' && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<
          string,
          unknown
        >;
        return jsonResponse(
          {
            ...secretGiftIdea,
            id: 'idea-gemini-gift-public',
            title: String(body.title),
            isSecret: Boolean(body.isSecret),
            source: 'gemini',
          },
          201,
        );
      }
      return new Response(null, { status: 404 });
    });

    const user = userEvent.setup();
    renderIdeas('presentes');
    await screen.findByText('Colar com pingente de lua');

    await user.click(screen.getByRole('button', { name: /gerar com ia/i }));
    const genPanel = screen.getByRole('region', { name: /gerador gemini/i });
    await user.click(
      within(genPanel).getByRole('button', { name: /gerar sugestões/i }),
    );
    await within(genPanel).findByText('Kindle Paperwhite');

    await user.click(
      within(genPanel).getByRole('button', { name: /salvar na lista/i }),
    );

    const savedButton = await within(genPanel).findByRole('button', {
      name: /salvo na lista/i,
    });
    expect(savedButton).toBeDisabled();
    expect(
      within(genPanel).queryByRole('button', { name: /salvar no modo secreto/i }),
    ).not.toBeInTheDocument();
  });

  it('suppresses stale items from previous filter when switching category fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const rawUrl = typeof input === 'string' ? input : input.toString();
      const url = new URL(rawUrl, 'http://localhost');
      if (url.pathname === '/api/auth/me') {
        return jsonResponse({ user: thiagoUser });
      }
      if (url.pathname === '/api/ideas') {
        if (url.searchParams.get('category') === 'food') {
          return jsonResponse({ error: 'Erro ao carregar lugares' }, 500);
        }
        return jsonResponse({ ideas: [dateIdea] });
      }
      return new Response(null, { status: 404 });
    });

    const user = userEvent.setup();
    renderIdeas('dates');
    expect(
      await screen.findByText('Piquenique no pôr do sol'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /lugares para comer/i }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Erro ao carregar lugares');
    expect(
      screen.queryByText('Piquenique no pôr do sol'),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Tentar novamente' }),
    ).toBeInTheDocument();
  });

  it('keeps secret gift cards free of shared "Agendar" links while showing it on Date cards', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const rawUrl = typeof input === 'string' ? input : input.toString();
      const url = new URL(rawUrl, 'http://localhost');
      if (url.pathname === '/api/auth/me') {
        return jsonResponse({ user: thiagoUser });
      }
      if (url.pathname === '/api/ideas') {
        if (url.searchParams.get('category') === 'gift') {
          return jsonResponse({ ideas: [secretGiftIdea] });
        }
        return jsonResponse({ ideas: [dateIdea] });
      }
      return new Response(null, { status: 404 });
    });

    const user = userEvent.setup();
    renderIdeas('dates');
    const dateCard = (
      await screen.findByText('Piquenique no pôr do sol')
    ).closest('article') as HTMLElement;
    expect(
      within(dateCard).getByRole('link', { name: /agendar/i }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^presentes$/i }));
    const giftCard = (
      await screen.findByText('Colar com pingente de lua')
    ).closest('article') as HTMLElement;
    expect(
      within(giftCard).queryByRole('link', { name: /agendar/i }),
    ).not.toBeInTheDocument();
  });
});
