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
});
