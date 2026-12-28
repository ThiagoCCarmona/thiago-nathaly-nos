import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../context/AuthContext';
import { AppShell } from './AppShell';

const thiagoUser = {
  id: 'u-thiago',
  username: 'thiago',
  displayName: 'Thiago',
};

function mockMeAuthenticated() {
  return vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response(JSON.stringify({ user: thiagoUser }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
}

function renderShell(initialPath: string) {
  mockMeAuthenticated();
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <AuthProvider>
        <Routes>
          <Route path="/app" element={<AppShell />}>
            <Route index element={<div>Conteúdo Início</div>} />
            <Route path="nos" element={<div>Conteúdo Nós</div>} />
            <Route path="chat" element={<div>Conteúdo Chat</div>} />
            <Route path="mapa" element={<div>Conteúdo Mapa</div>} />
            <Route path="hub" element={<div>Conteúdo Hub</div>} />
          </Route>
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('AppShell', () => {
  it('renders all 5 tabs inside an accessible navigation landmark with expected hrefs', async () => {
    renderShell('/app');

    const nav = await screen.findByRole('navigation', {
      name: /navegação principal/i,
    });

    const expectedTabs: Array<[string, string]> = [
      ['Início', '/app'],
      ['Nós', '/app/nos'],
      ['Chat', '/app/chat'],
      ['Mapa', '/app/mapa'],
      ['Hub', '/app/hub'],
    ];

    for (const [label, href] of expectedTabs) {
      const link = within(nav).getByRole('link', { name: label });
      expect(link).toHaveAttribute('href', href);
    }

    expect(within(nav).getByRole('link', { name: 'Início' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(
      within(nav).getByRole('link', { name: 'Chat' }),
    ).not.toHaveAttribute('aria-current');
    expect(nav.className).toContain('pb-[max(12px,env(safe-area-inset-bottom))]');
    expect(nav.className).toContain('pl-[max(8px,env(safe-area-inset-left))]');
    expect(nav.className).toContain('pr-[max(8px,env(safe-area-inset-right))]');
  });

  it('marks the active nested tab with aria-current="page" and does not mark Início', async () => {
    renderShell('/app/chat');

    const nav = await screen.findByRole('navigation', {
      name: /navegação principal/i,
    });

    expect(within(nav).getByRole('link', { name: 'Chat' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(
      within(nav).getByRole('link', { name: 'Início' }),
    ).not.toHaveAttribute('aria-current');
    expect(screen.getByText('Conteúdo Chat')).toBeInTheDocument();
  });
});
