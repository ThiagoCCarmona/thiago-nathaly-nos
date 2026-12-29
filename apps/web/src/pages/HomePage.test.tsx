import type {
  CounterDto,
  PartnerAvatarProfile,
  PostDto,
} from '@nos/shared';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../context/AuthContext';
import { HomePage } from './HomePage';

const thiagoUser = {
  id: 'u-thiago',
  username: 'thiago' as const,
  displayName: 'Thiago',
};

const initialCounters: CounterDto[] = [
  {
    id: 'c-reset',
    title: 'Dias sem se ver',
    mode: 'since_reset',
    referenceDate: '2026-12-20',
    accentColor: 'pink',
    isPublic: false,
    showInCalendar: true,
    sortOrder: 0,
    days: 8,
    updatedAt: '2026-12-28T12:00:00.000Z',
  },
];

const initialPosts: PostDto[] = [
  {
    id: 'p-pub',
    author: { id: 'u-nathaly', username: 'nathaly', displayName: 'Nathaly' },
    content: 'Registro público do café.',
    media: [],
    isPublic: true,
    likeCount: 2,
    likedByMe: false,
    createdAt: '2026-12-27T10:00:00.000Z',
    updatedAt: '2026-12-27T10:00:00.000Z',
  },
  {
    id: 'p-priv',
    author: { id: 'u-thiago', username: 'thiago', displayName: 'Thiago' },
    content: 'Bilhete privado de boa noite.',
    media: [],
    isPublic: false,
    likeCount: 1,
    likedByMe: true,
    createdAt: '2026-12-26T22:00:00.000Z',
    updatedAt: '2026-12-26T22:00:00.000Z',
  },
];

const initialProfiles: PartnerAvatarProfile[] = [
  {
    username: 'thiago',
    displayName: 'Thiago',
    avatarMediaId: 'av-t',
    avatarUrl: '/api/media/av-t',
    activeFrame: {
      id: '00000000-0000-4000-a000-000000000002',
      name: 'Azul Elétrico',
      isPreset: true,
      config: {
        borderStyle: 'glow',
        primaryColor: '#38BDF8',
        thickness: 3,
        glowIntensity: 12,
      },
      overlayMediaId: null,
      overlayUrl: null,
      createdAt: '2026-12-28T12:00:00.000Z',
    },
  },
  {
    username: 'nathaly',
    displayName: 'Nathaly',
    avatarMediaId: 'av-n',
    avatarUrl: '/api/media/av-n',
    activeFrame: null,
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
      if (url === '/api/counters' && method === 'GET') {
        return new Response(JSON.stringify({ counters: initialCounters }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/counters/c-reset/reset' && method === 'POST') {
        return new Response(
          JSON.stringify({
            ...initialCounters[0],
            referenceDate: '2026-12-28',
            days: 0,
            updatedAt: '2026-12-28T17:00:00.000Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.startsWith('/api/posts') && method === 'GET') {
        return new Response(JSON.stringify({ posts: initialPosts }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/posts' && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          content: string;
          isPublic: boolean;
        };
        const created: PostDto = {
          id: 'p-new',
          author: thiagoUser,
          content: body.content,
          media: [],
          isPublic: body.isPublic,
          likeCount: 0,
          likedByMe: false,
          createdAt: '2026-12-28T17:05:00.000Z',
          updatedAt: '2026-12-28T17:05:00.000Z',
        };
        return new Response(JSON.stringify(created), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/posts/p-priv' && method === 'PATCH') {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          isPublic: boolean;
        };
        return new Response(
          JSON.stringify({
            ...initialPosts[1],
            isPublic: body.isPublic,
            updatedAt: '2026-12-28T17:06:00.000Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/avatars/profiles' && method === 'GET') {
        return new Response(JSON.stringify({ profiles: initialProfiles }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/notifications/presets' && method === 'GET') {
        return new Response(JSON.stringify({ presets: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      return new Response(null, { status: 404 });
    });
}

function renderHomePage() {
  const fetchSpy = setupFetchMock();
  render(
    <MemoryRouter initialEntries={['/app']}>
      <AuthProvider>
        <HomePage />
      </AuthProvider>
    </MemoryRouter>,
  );
  return fetchSpy;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('HomePage', () => {
  it('loads counters, posts, and framed partner avatars and resets since_reset counter in 1 tap', async () => {
    const fetchSpy = renderHomePage();
    const user = userEvent.setup();

    expect(
      await screen.findByRole('heading', { name: /olá, thiago/i }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText('Dias sem se ver'),
    ).toBeInTheDocument();
    expect(screen.getByText('8')).toBeInTheDocument();
    expect(
      screen.getAllByRole('img', { name: 'Avatar de Thiago' }).length,
    ).toBeGreaterThanOrEqual(1);

    const resetButton = screen.getByRole('button', {
      name: /nos vimos hoje/i,
    });
    await user.click(resetButton);

    await waitFor(() => {
      expect(screen.getByText('0')).toBeInTheDocument();
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/counters/c-reset/reset',
      expect.objectContaining({ method: 'POST', credentials: 'include' }),
    );
  });

  it('filters feed between Públicos and Privados', async () => {
    renderHomePage();
    const user = userEvent.setup();

    expect(
      await screen.findByText('Registro público do café.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Bilhete privado de boa noite.'),
    ).toBeInTheDocument();

    const filterGroup = screen.getByRole('group', { name: /filtrar posts/i });
    await user.click(
      within(filterGroup).getByRole('button', { name: 'Públicos' }),
    );

    expect(screen.getByText('Registro público do café.')).toBeInTheDocument();
    expect(
      screen.queryByText('Bilhete privado de boa noite.'),
    ).not.toBeInTheDocument();

    await user.click(
      within(filterGroup).getByRole('button', { name: 'Privados' }),
    );

    expect(
      screen.queryByText('Registro público do café.'),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText('Bilhete privado de boa noite.'),
    ).toBeInTheDocument();
  });

  it('creates a new post and toggles existing post visibility via PATCH', async () => {
    const fetchSpy = renderHomePage();
    const user = userEvent.setup();

    const textarea = await screen.findByLabelText(/texto do post/i);
    await user.type(textarea, 'Novo jantar em casa.');
    await user.click(screen.getByRole('button', { name: /publicar/i }));

    expect(
      await screen.findByText('Novo jantar em casa.'),
    ).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/posts',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          content: 'Novo jantar em casa.',
          mediaIds: [],
          isPublic: false,
        }),
      }),
    );

    const privateCard = screen
      .getByText('Bilhete privado de boa noite.')
      .closest('article') as HTMLElement;
    const toggleBtn = within(privateCard).getByRole('button', {
      name: /tornar público/i,
    });
    await user.click(toggleBtn);

    await waitFor(() => {
      expect(
        within(privateCard).getByRole('button', { name: /tornar privado/i }),
      ).toBeInTheDocument();
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/posts/p-priv',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ isPublic: true }),
      }),
    );
  });

  it('suppresses empty-state copy on failed initial load and offers retry', async () => {
    let attempts = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/auth/me') {
        return new Response(JSON.stringify({ user: thiagoUser }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/counters') {
        attempts += 1;
        if (attempts === 1) {
          return new Response(
            JSON.stringify({ error: 'Servidor indisponível' }),
            {
              status: 500,
              headers: { 'Content-Type': 'application/json' },
            },
          );
        }
        return new Response(JSON.stringify({ counters: initialCounters }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.startsWith('/api/posts')) {
        return new Response(JSON.stringify({ posts: initialPosts }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/avatars/profiles') {
        return new Response(JSON.stringify({ profiles: initialProfiles }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/notifications/presets') {
        return new Response(JSON.stringify({ presets: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(null, { status: 404 });
    });

    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/app']}>
        <AuthProvider>
          <HomePage />
        </AuthProvider>
      </MemoryRouter>,
    );

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Servidor indisponível');
    expect(alert.className).not.toMatch(/pink/i);
    expect(
      screen.queryByText(/crie o primeiro contador/i),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/ainda não há posts no feed/i),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText('Dias sem se ver')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('preserves succeeded uploads and shows inline composer error on partial multi-photo failure', async () => {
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
      if (url === '/api/counters') {
        return new Response(JSON.stringify({ counters: initialCounters }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.startsWith('/api/posts') && method === 'GET') {
        return new Response(JSON.stringify({ posts: initialPosts }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/avatars/profiles') {
        return new Response(JSON.stringify({ profiles: initialProfiles }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/media/upload' && method === 'POST') {
        uploadCalls += 1;
        if (uploadCalls === 1) {
          return new Response(
            JSON.stringify({
              id: 'm-ok',
              url: '/api/media/m-ok',
              mimeType: 'image/jpeg',
              width: 800,
              height: 600,
              sizeBytes: 12345,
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
      <MemoryRouter initialEntries={['/app']}>
        <AuthProvider>
          <HomePage />
        </AuthProvider>
      </MemoryRouter>,
    );

    const fileInput = await screen.findByLabelText(
      /selecionar fotos para o post/i,
    );
    const okFile = new File(['ok'], 'ok.jpg', { type: 'image/jpeg' });
    const badFile = new File(['bad'], 'bad.jpg', { type: 'image/jpeg' });

    await user.upload(fileInput, [okFile, badFile]);

    const composerSection = screen.getByRole('region', { name: 'Novo post' });
    const previewImg = await within(composerSection).findByRole('img', {
      name: 'Prévia da foto',
    });
    expect(previewImg).toHaveAttribute('src', '/api/media/m-ok');

    const inlineAlert = within(composerSection).getByRole('alert');
    expect(inlineAlert).toHaveTextContent('1 foto falhou ao enviar (1 adicionada).');
    expect(inlineAlert.className).not.toMatch(/pink/i);
  });

  it('shows inline validation error inside the counter form when title is empty', async () => {
    renderHomePage();
    const user = userEvent.setup();

    await screen.findByText('Dias sem se ver');
    await user.click(screen.getByRole('button', { name: /novo contador/i }));

    const countersSection = screen.getByRole('region', {
      name: 'Contadores do casal',
    });
    await user.click(
      within(countersSection).getByRole('button', { name: 'Criar contador' }),
    );

    const inlineAlert = within(countersSection).getByRole('alert');
    expect(inlineAlert).toHaveTextContent('Informe um título para o contador.');
    expect(inlineAlert.className).not.toMatch(/pink/i);
  });

  it('renders QuickPushBar with presets, link to settings, and sends a quick notification', async () => {
    const fetchSpy = vi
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
        if (url === '/api/counters') {
          return new Response(JSON.stringify({ counters: initialCounters }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.startsWith('/api/posts')) {
          return new Response(JSON.stringify({ posts: initialPosts }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url === '/api/avatars/profiles') {
          return new Response(JSON.stringify({ profiles: initialProfiles }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url === '/api/notifications/presets' && method === 'GET') {
          return new Response(
            JSON.stringify({
              presets: [
                {
                  id: '00000000-0000-4000-b000-000000000001',
                  title: 'Tô com saudade',
                  body: 'Saudade!',
                  icon: 'heart',
                  sortOrder: 0,
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (
          url ===
            '/api/notifications/presets/00000000-0000-4000-b000-000000000001/send' &&
          method === 'POST'
        ) {
          return new Response(
            JSON.stringify({
              id: 'n-home-1',
              senderId: 'u-thiago',
              senderUsername: 'thiago',
              senderDisplayName: 'Thiago',
              recipientId: 'u-nathaly',
              recipientUsername: 'nathaly',
              recipientDisplayName: 'Nathaly',
              title: 'Tô com saudade',
              body: 'Saudade!',
              category: 'quick_preset',
              deepLink: '/app/hub/notificacoes',
              createdAt: '2026-12-28T18:00:00.000Z',
            }),
            { status: 201, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(null, { status: 404 });
      });

    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/app']}>
        <AuthProvider>
          <HomePage />
        </AuthProvider>
      </MemoryRouter>,
    );

    const quickSection = await screen.findByRole('region', {
      name: /notificações rápidas/i,
    });
    expect(
      within(quickSection).getByRole('link', { name: /configurar/i }),
    ).toHaveAttribute('href', '/app/hub/notificacoes');

    const presetBtn = await within(quickSection).findByRole('button', {
      name: 'Tô com saudade',
    });
    await user.click(presetBtn);

    expect(await within(quickSection).findByRole('status')).toHaveTextContent(
      /Tô com saudade.*Nathaly/i,
    );
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/notifications/presets/00000000-0000-4000-b000-000000000001/send',
      expect.objectContaining({ method: 'POST', credentials: 'include' }),
    );
  });

  it('creates a counter with Brazilian date input (dd/mm/aaaa) and allows hiding it from the calendar', async () => {
    const fetchSpy = setupFetchMock();
    const user = userEvent.setup();

    render(
      <MemoryRouter initialEntries={['/app']}>
        <AuthProvider>
          <HomePage />
        </AuthProvider>
      </MemoryRouter>,
    );

    await screen.findByText('Dias sem se ver');
    await user.click(screen.getByRole('button', { name: /novo contador/i }));

    await user.type(screen.getByLabelText(/^título$/i), 'Nosso marco');
    const dateInput = screen.getByLabelText(/data de referência/i);
    await user.clear(dateInput);
    await user.type(dateInput, '12/06/2024');

    const calToggle = screen.getByRole('button', {
      name: /mostrar no calendário/i,
    });
    expect(calToggle).toHaveAttribute('aria-pressed', 'true');
    await user.click(calToggle);
    expect(
      screen.getByRole('button', { name: /oculto no calendário/i }),
    ).toHaveAttribute('aria-pressed', 'false');

    await user.click(screen.getByRole('button', { name: /criar contador/i }));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/counters',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('"referenceDate":"2024-06-12"'),
        }),
      );
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/counters',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('"showInCalendar":false'),
        }),
      );
    });
  });
});
