import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../context/AuthContext';
import { LoginPage } from './LoginPage';

const thiagoUser = {
  id: 'u-thiago',
  username: 'thiago',
  displayName: 'Thiago',
};

function renderLogin() {
  return render(
    <MemoryRouter initialEntries={['/login']}>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/app" element={<div>Área privada</div>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('LoginPage', () => {
  it('submits valid credentials and navigates to /app', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url === '/api/auth/me') {
          return new Response(JSON.stringify({ error: 'Não autenticado' }), {
            status: 401,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url === '/api/auth/login') {
          return new Response(JSON.stringify({ user: thiagoUser }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(null, { status: 404 });
      });

    const user = userEvent.setup();
    renderLogin();

    await user.type(await screen.findByLabelText(/usuário/i), 'thiago');
    await user.type(screen.getByLabelText(/^senha$/i), 'supersecret123');
    await user.click(screen.getByRole('button', { name: /^entrar$/i }));

    expect(await screen.findByText('Área privada')).toBeInTheDocument();

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/auth/login',
        expect.objectContaining({
          method: 'POST',
          credentials: 'include',
          body: JSON.stringify({
            username: 'thiago',
            password: 'supersecret123',
          }),
        }),
      );
    });
  });

  it('displays the API error alert on 401 invalid credentials', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/auth/me') {
        return new Response(JSON.stringify({ error: 'Não autenticado' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/auth/login') {
        return new Response(
          JSON.stringify({ error: 'Usuário ou senha inválidos' }),
          {
            status: 401,
            headers: { 'Content-Type': 'application/json' },
          },
        );
      }
      return new Response(null, { status: 404 });
    });

    const user = userEvent.setup();
    renderLogin();

    await user.type(await screen.findByLabelText(/usuário/i), 'thiago');
    await user.type(screen.getByLabelText(/^senha$/i), 'errada');
    await user.click(screen.getByRole('button', { name: /^entrar$/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Usuário ou senha inválidos');
    expect(alert.className).not.toMatch(/pink/i);
  });

  it('has no signup or forgot-password links and shows server reset note', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: 'Não autenticado' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    renderLogin();

    await screen.findByRole('heading', { name: /entrar/i });

    expect(
      screen.queryByRole('link', { name: /cadastr|criar conta|registr|signup/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /cadastr|criar conta|registr|signup/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: /esqueci/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /esqueci/i }),
    ).not.toBeInTheDocument();

    expect(screen.getByText(/servidor/i)).toBeInTheDocument();
  });
});
