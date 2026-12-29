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
    if (url === '/api/widget/tokens') {
      return new Response(JSON.stringify({ tokens: [] }), {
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
        if (url === '/api/widget/tokens') {
          return new Response(JSON.stringify({ tokens: [] }), {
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
      if (url === '/api/widget/tokens') {
        return new Response(JSON.stringify({ tokens: [] }), {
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
      if (url === '/api/widget/tokens') {
        return new Response(JSON.stringify({ tokens: [] }), {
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

  it('renders live Phase 3 Hub links with zero "Em breve" copy and manages Widget API tokens', async () => {
    let tokens = [
      {
        id: 'tok-existing',
        label: 'Widget Antigo',
        lastUsedAt: null,
        createdAt: '2026-12-01T10:00:00.000Z',
      },
    ];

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
        if (url === '/api/avatars/profiles') {
          return new Response(JSON.stringify({ profiles: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url === '/api/widget/tokens' && method === 'GET') {
          return new Response(JSON.stringify({ tokens }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url === '/api/widget/tokens' && method === 'POST') {
          const payload = JSON.parse(String(init?.body ?? '{}')) as {
            label: string;
          };
          const created = {
            id: 'tok-new',
            label: payload.label,
            lastUsedAt: null,
            createdAt: '2026-12-28T12:00:00.000Z',
          };
          tokens = [created, ...tokens];
          return new Response(
            JSON.stringify({
              token: created,
              rawToken: 'nosw_secret_raw_token_123',
            }),
            {
              status: 201,
              headers: { 'Content-Type': 'application/json' },
            },
          );
        }
        if (url === '/api/widget/tokens/tok-new' && method === 'DELETE') {
          tokens = tokens.filter((t) => t.id !== 'tok-new');
          return new Response(JSON.stringify({ ok: true }), {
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

    expect(
      await screen.findByRole('heading', { name: /^hub$/i }),
    ).toBeInTheDocument();

    // Zero "Em breve" placeholders left
    expect(screen.queryByText(/em breve/i)).not.toBeInTheDocument();

    // All 5 Phase 3 module links are live
    expect(
      screen.getByRole('link', { name: /agenda & disponibilidade/i }),
    ).toHaveAttribute('href', '/app/hub/agenda');
    expect(
      screen.getByRole('link', { name: /sac do casal/i }),
    ).toHaveAttribute('href', '/app/hub/sac');
    expect(
      screen.getByRole('link', { name: /ideias & roleta/i }),
    ).toHaveAttribute('href', '/app/nos?tab=ideias');
    expect(
      screen.getByRole('link', { name: /presentes & modo secreto/i }),
    ).toHaveAttribute('href', '/app/nos?tab=ideias&sub=presentes');
    expect(
      screen.getByRole('link', { name: /metas do casal/i }),
    ).toHaveAttribute('href', '/app/nos?tab=metas');

    // Create Widget API token
    expect(await screen.findByText('Widget Antigo')).toBeInTheDocument();
    await user.type(
      screen.getByLabelText(/nome do token/i),
      'iPhone 17 Pro',
    );
    await user.click(screen.getByRole('button', { name: /gerar token/i }));

    expect(
      await screen.findByText('nosw_secret_raw_token_123'),
    ).toBeInTheDocument();
    expect(screen.getByText(/não será exibido novamente/i)).toBeInTheDocument();

    // Revoke token with inline confirmation
    const createdRow = screen
      .getAllByText('iPhone 17 Pro')
      .map((el) => el.closest('li'))
      .find(Boolean);
    expect(createdRow).toBeDefined();
    await user.click(
      within(createdRow as HTMLElement).getByRole('button', {
        name: /revogar/i,
      }),
    );
    await user.click(
      within(createdRow as HTMLElement).getByRole('button', {
        name: /confirmar/i,
      }),
    );

    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/widget/tokens/tok-new',
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('resolves lazy-loaded private route (/app/hub/sac) cleanly through Suspense', async () => {
    mockAuthMe(thiagoUser);

    render(
      <MemoryRouter initialEntries={['/app/hub/sac']}>
        <App />
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole('heading', { name: /sac do casal/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('navigation', { name: /navegação principal/i }),
    ).toBeInTheDocument();
  });
});
