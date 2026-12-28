import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';

const thiagoUser = {
  id: 'u-thiago',
  username: 'thiago',
  displayName: 'Thiago',
};

function mockAuthMe(user: typeof thiagoUser | null) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url === '/api/auth/me') {
      if (user) {
        return new Response(JSON.stringify({ user }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ error: 'Não autenticado' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url === '/api/public/showcase') {
      return new Response(
        JSON.stringify({
          publicCoverUrl: null,
          publicSubtitle: null,
          counters: [],
          posts: [],
          timeline: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url === '/api/counters') {
      return new Response(JSON.stringify({ counters: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.startsWith('/api/posts')) {
      return new Response(JSON.stringify({ posts: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url === '/api/avatars/profiles') {
      return new Response(JSON.stringify({ profiles: [] }), {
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
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('App routing and auth guard', () => {
  it('renders public showcase on / with Entrar link and no private avatars when unauthenticated', async () => {
    mockAuthMe(null);

    render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>,
    );

    const entrarLink = await screen.findByRole('link', { name: /entrar/i });
    expect(entrarLink).toHaveAttribute('href', '/login');
    expect(screen.getByText(/Thiago & Nathaly/i)).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /avatar/i })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('navigation', { name: /navegação principal/i }),
    ).not.toBeInTheDocument();
  });

  it('redirects unauthenticated visits to /app/chat straight to /login', async () => {
    mockAuthMe(null);

    render(
      <MemoryRouter initialEntries={['/app/chat']}>
        <App />
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole('heading', { name: /entrar/i }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/usuário/i)).toBeInTheDocument();
    expect(
      screen.queryByRole('navigation', { name: /navegação principal/i }),
    ).not.toBeInTheDocument();
  });

  it('renders private 5-tab AppShell on /app when authenticated', async () => {
    mockAuthMe(thiagoUser);

    render(
      <MemoryRouter initialEntries={['/app']}>
        <App />
      </MemoryRouter>,
    );

    const nav = await screen.findByRole('navigation', {
      name: /navegação principal/i,
    });
    expect(within(nav).getAllByRole('link')).toHaveLength(5);
    expect(within(nav).getByRole('link', { name: 'Início' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(
      screen.getByRole('heading', { name: /olá, thiago/i }),
    ).toBeInTheDocument();
  });

  it('logs out from Hub and redirects to /login', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url === '/api/auth/me') {
          return new Response(JSON.stringify({ user: thiagoUser }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url === '/api/auth/logout') {
          return new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url === '/api/avatars/profiles') {
          return new Response(JSON.stringify({ profiles: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(null, { status: 404 });
      });

    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/app/hub']}>
        <App />
      </MemoryRouter>,
    );

    const logoutButton = await screen.findByRole('button', { name: /^sair$/i });
    await user.click(logoutButton);

    expect(
      await screen.findByRole('heading', { name: /entrar/i }),
    ).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/auth/logout',
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
      }),
    );
  });

  it('keeps user signed in and displays a neutral error alert when logout fails with 500', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/auth/me') {
        return new Response(JSON.stringify({ user: thiagoUser }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/auth/logout') {
        return new Response(
          JSON.stringify({ error: 'Falha ao encerrar sessão' }),
          {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
          },
        );
      }
      if (url === '/api/avatars/profiles') {
        return new Response(JSON.stringify({ profiles: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(null, { status: 404 });
    });

    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/app/hub']}>
        <App />
      </MemoryRouter>,
    );

    const logoutButton = await screen.findByRole('button', { name: /^sair$/i });
    await user.click(logoutButton);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Falha ao encerrar sessão');
    expect(alert.className).not.toMatch(/pink/i);
    expect(
      screen.getByRole('heading', { name: /^hub$/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: /entrar/i }),
    ).not.toBeInTheDocument();
  });

  it('clears local session and redirects to /login when logout returns 401', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/auth/me') {
        return new Response(JSON.stringify({ user: thiagoUser }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/auth/logout') {
        return new Response(JSON.stringify({ error: 'Não autenticado' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/avatars/profiles') {
        return new Response(JSON.stringify({ profiles: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(null, { status: 404 });
    });

    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/app/hub']}>
        <App />
      </MemoryRouter>,
    );

    const logoutButton = await screen.findByRole('button', { name: /^sair$/i });
    await user.click(logoutButton);

    expect(
      await screen.findByRole('heading', { name: /entrar/i }),
    ).toBeInTheDocument();
  });
});
