import type { TimelineItemDto } from '@nos/shared';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../context/AuthContext';
import { NosPage } from './NosPage';

const thiagoUser = {
  id: 'u-thiago',
  username: 'thiago' as const,
  displayName: 'Thiago',
};

const initialItems: TimelineItemDto[] = [
  {
    id: 'tl-1',
    author: thiagoUser,
    title: 'Primeiro Natal juntos',
    description: 'Jantar incrível com música boa.',
    eventDate: '2026-12-25',
    locationName: 'São Paulo',
    lat: null,
    lng: null,
    media: [
      {
        id: 'm-1',
        url: '/api/media/m-1',
        width: 1000,
        height: 800,
      },
    ],
    isPublic: false,
    createdAt: '2026-12-26T10:00:00.000Z',
  },
  {
    id: 'tl-2',
    author: { id: 'u-nathaly', username: 'nathaly', displayName: 'Nathaly' },
    title: 'Viagem para a praia',
    description: 'Pôr do sol inesquecível.',
    eventDate: '2025-07-14',
    locationName: 'Ubatuba',
    lat: null,
    lng: null,
    media: [],
    isPublic: true,
    createdAt: '2025-07-15T18:00:00.000Z',
  },
];

function setupFetchMock() {
  return vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';

      if (url === '/api/auth/me') {
        return new Response(JSON.stringify({ user: thiagoUser }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/timeline' && method === 'GET') {
        return new Response(JSON.stringify({ items: initialItems }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/timeline/tl-1' && method === 'PATCH') {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          isPublic?: boolean;
        };
        return new Response(
          JSON.stringify({
            ...initialItems[0],
            isPublic: body.isPublic ?? initialItems[0]!.isPublic,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/timeline' && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          title: string;
          description: string | null;
          eventDate: string;
          locationName: string | null;
          mediaIds: string[];
          isPublic: boolean;
        };
        const created: TimelineItemDto = {
          id: 'tl-new',
          author: thiagoUser,
          title: body.title,
          description: body.description,
          eventDate: body.eventDate,
          locationName: body.locationName,
          lat: null,
          lng: null,
          media: [],
          isPublic: body.isPublic,
          createdAt: '2026-12-28T17:10:00.000Z',
        };
        return new Response(JSON.stringify(created), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/timeline/tl-2' && method === 'DELETE') {
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(null, { status: 404 });
    });
}

function renderNosPage() {
  const fetchSpy = setupFetchMock();
  render(
    <MemoryRouter initialEntries={['/app/nos']}>
      <AuthProvider>
        <NosPage />
      </AuthProvider>
    </MemoryRouter>,
  );
  return fetchSpy;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('NosPage', () => {
  it('renders timeline items grouped by Year and Month and toggles visibility via PATCH', async () => {
    const fetchSpy = renderNosPage();
    const user = userEvent.setup();

    expect(
      await screen.findByText('Primeiro Natal juntos'),
    ).toBeInTheDocument();
    expect(screen.getByText('Viagem para a praia')).toBeInTheDocument();

    expect(screen.getByRole('heading', { name: '2026' })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /dezembro/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '2025' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /julho/i })).toBeInTheDocument();

    const firstCard = screen
      .getByText('Primeiro Natal juntos')
      .closest('article') as HTMLElement;
    expect(within(firstCard).getByText('Privado')).toBeInTheDocument();

    await user.click(
      within(firstCard).getByRole('button', { name: /tornar público/i }),
    );

    await waitFor(() => {
      expect(within(firstCard).getByText('Público')).toBeInTheDocument();
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/timeline/tl-1',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ isPublic: true }),
      }),
    );
  });

  it('creates a new milestone with title, date, location, and description via POST /api/timeline', async () => {
    const fetchSpy = renderNosPage();
    const user = userEvent.setup();

    await screen.findByText('Primeiro Natal juntos');
    await user.click(screen.getByRole('button', { name: /novo marco/i }));

    await user.type(screen.getByLabelText(/^título$/i), 'Nosso café especial');
    const dateInput = screen.getByLabelText(/data do marco/i);
    await user.clear(dateInput);
    await user.type(dateInput, '05/11/2026');
    await user.type(screen.getByLabelText(/^local$/i), 'Curitiba');
    await user.type(
      screen.getByLabelText(/descrição/i),
      'Manhã fria com croissant e conversa longa.',
    );

    await user.click(screen.getByRole('button', { name: /criar marco/i }));

    expect(await screen.findByText('Nosso café especial')).toBeInTheDocument();
    expect(screen.getByText('Curitiba')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /novembro/i }),
    ).toBeInTheDocument();

    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/timeline',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          title: 'Nosso café especial',
          description: 'Manhã fria com croissant e conversa longa.',
          eventDate: '2026-11-05',
          locationName: 'Curitiba',
          mediaIds: [],
          isPublic: false,
        }),
      }),
    );
  });

  it('opens the photo lightbox and closes on Escape', async () => {
    renderNosPage();
    const user = userEvent.setup();

    const thumbBtn = await screen.findByRole('button', {
      name: /ampliar foto 1 de primeiro natal juntos/i,
    });
    await user.click(thumbBtn);

    expect(
      await screen.findByRole('dialog', { name: /visualizador de fotos/i }),
    ).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: /visualizador de fotos/i }),
      ).not.toBeInTheDocument();
    });
  });

  it('suppresses empty state and offers retry when initial timeline load fails', async () => {
    let attempts = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/auth/me') {
        return new Response(JSON.stringify({ user: thiagoUser }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/timeline') {
        attempts += 1;
        if (attempts === 1) {
          return new Response(
            JSON.stringify({ error: 'Falha ao carregar timeline' }),
            {
              status: 500,
              headers: { 'Content-Type': 'application/json' },
            },
          );
        }
        return new Response(JSON.stringify({ items: initialItems }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(null, { status: 404 });
    });

    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/app/nos']}>
        <AuthProvider>
          <NosPage />
        </AuthProvider>
      </MemoryRouter>,
    );

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Falha ao carregar timeline');
    expect(alert.className).not.toMatch(/pink/i);
    expect(
      screen.queryByText(/nenhum marco registrado ainda/i),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(
      await screen.findByText('Primeiro Natal juntos'),
    ).toBeInTheDocument();
  });

  it('preserves succeeded uploads on partial multi-photo failure inside the milestone form', async () => {
    let uploadCalls = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';
      if (url === '/api/auth/me') {
        return new Response(JSON.stringify({ user: thiagoUser }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/timeline' && method === 'GET') {
        return new Response(JSON.stringify({ items: initialItems }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/media/upload' && method === 'POST') {
        uploadCalls += 1;
        if (uploadCalls === 1) {
          return new Response(
            JSON.stringify({
              id: 'm-tl-ok',
              url: '/api/media/m-tl-ok',
              mimeType: 'image/jpeg',
              width: 800,
              height: 600,
              sizeBytes: 12000,
            }),
            { status: 201, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(JSON.stringify({ error: 'Formato inválido' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(null, { status: 404 });
    });

    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/app/nos']}>
        <AuthProvider>
          <NosPage />
        </AuthProvider>
      </MemoryRouter>,
    );

    await screen.findByText('Primeiro Natal juntos');
    await user.click(screen.getByRole('button', { name: /novo marco/i }));

    const fileInput = screen.getByLabelText(/selecionar fotos para o marco/i);
    await user.upload(fileInput, [
      new File(['ok'], 'ok.jpg', { type: 'image/jpeg' }),
      new File(['bad'], 'bad.jpg', { type: 'image/jpeg' }),
    ]);

    const previewImg = await screen.findByRole('img', {
      name: 'Prévia da foto do marco',
    });
    expect(previewImg).toHaveAttribute('src', '/api/media/m-tl-ok');

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('1 foto falhou ao enviar (1 adicionada).');
    expect(alert.className).not.toMatch(/pink/i);
  });

  it('switches between WAI-ARIA tabs Linha do Tempo, Ideias, and Metas with keyboard support', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const rawUrl = typeof input === 'string' ? input : input.toString();
      const url = new URL(rawUrl, 'http://localhost');
      if (url.pathname === '/api/auth/me') {
        return new Response(JSON.stringify({ user: thiagoUser }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.pathname === '/api/timeline') {
        return new Response(JSON.stringify({ items: initialItems }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.pathname === '/api/ideas') {
        return new Response(JSON.stringify({ ideas: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.pathname === '/api/goals') {
        return new Response(JSON.stringify({ goals: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(null, { status: 404 });
    });

    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/app/nos']}>
        <AuthProvider>
          <NosPage />
        </AuthProvider>
      </MemoryRouter>,
    );

    const timelineTab = await screen.findByRole('tab', {
      name: 'Linha do Tempo',
    });
    const ideasTab = screen.getByRole('tab', { name: 'Ideias' });
    const goalsTab = screen.getByRole('tab', { name: 'Metas' });

    expect(timelineTab).toHaveAttribute('aria-selected', 'true');
    expect(ideasTab).toHaveAttribute('aria-selected', 'false');
    expect(goalsTab).toHaveAttribute('aria-selected', 'false');
    expect(
      await screen.findByText('Primeiro Natal juntos'),
    ).toBeInTheDocument();

    // Move to Ideias via keyboard ArrowRight
    timelineTab.focus();
    await user.keyboard('{ArrowRight}');
    expect(ideasTab).toHaveAttribute('aria-selected', 'true');
    expect(ideasTab).toHaveFocus();
    expect(
      screen.getByRole('tabpanel', { name: 'Ideias' }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: /^dates$/i }),
    ).toBeInTheDocument();

    // Switch to Metas via click
    await user.click(goalsTab);
    expect(goalsTab).toHaveAttribute('aria-selected', 'true');
    expect(
      screen.getByRole('tabpanel', { name: 'Metas' }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: /nova meta/i }),
    ).toBeInTheDocument();
  });

  it('opens directly on Ideias (with ?sub=presentes) and Metas via URL deep links', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const rawUrl = typeof input === 'string' ? input : input.toString();
      const url = new URL(rawUrl, 'http://localhost');
      if (url.pathname === '/api/auth/me') {
        return new Response(JSON.stringify({ user: thiagoUser }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.pathname === '/api/ideas') {
        return new Response(JSON.stringify({ ideas: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.pathname === '/api/goals') {
        return new Response(JSON.stringify({ goals: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(null, { status: 404 });
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={['/app/nos?tab=ideias&sub=presentes']}>
        <AuthProvider>
          <NosPage />
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole('tab', { name: 'Ideias' }),
    ).toHaveAttribute('aria-selected', 'true');
    expect(
      await screen.findByRole('button', { name: /desejos da nathaly/i }),
    ).toBeInTheDocument();

    unmount();

    render(
      <MemoryRouter initialEntries={['/app/nos?tab=metas']}>
        <AuthProvider>
          <NosPage />
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole('tab', { name: 'Metas' }),
    ).toHaveAttribute('aria-selected', 'true');
    expect(
      await screen.findByRole('button', { name: /nova meta/i }),
    ).toBeInTheDocument();
  });
});
