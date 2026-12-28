import type { CoupleSettingsDto } from '@nos/shared';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ShowcaseSettingsPage } from './ShowcaseSettingsPage';

const initialSettings: CoupleSettingsDto = {
  publicCoverMediaId: 'cover-1',
  publicCoverUrl: '/api/media/cover-1',
  publicSubtitle: 'Nossa história em capítulos calmos.',
  regionCity: 'Curitiba, PR',
};

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/app/hub/vitrine']}>
      <ShowcaseSettingsPage />
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ShowcaseSettingsPage', () => {
  it('loads current settings and recovers after a failed load via "Tentar novamente" while suppressing the form until loaded', async () => {
    let getAttempts = 0;
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const url = typeof input === 'string' ? input : input.toString();
        const method = init?.method ?? 'GET';

        if (url === '/api/settings' && method === 'GET') {
          getAttempts += 1;
          if (getAttempts === 1) {
            return new Response(
              JSON.stringify({ error: 'Servidor indisponível' }),
              {
                status: 500,
                headers: { 'Content-Type': 'application/json' },
              },
            );
          }
          return new Response(JSON.stringify(initialSettings), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(null, { status: 404 });
      });

    const user = userEvent.setup();
    renderPage();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Servidor indisponível');
    expect(alert.className).not.toMatch(/pink/i);
    expect(
      screen.queryByRole('button', { name: /salvar configurações/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/subtítulo da vitrine/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    expect(
      await screen.findByRole('img', { name: 'Prévia da capa pública' }),
    ).toHaveAttribute('src', '/api/media/cover-1');
    expect(screen.getByLabelText(/subtítulo da vitrine/i)).toHaveValue(
      'Nossa história em capítulos calmos.',
    );
    expect(screen.getByLabelText(/cidade \/ região/i)).toHaveValue(
      'Curitiba, PR',
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(getAttempts).toBe(2);
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/settings',
      expect.objectContaining({ credentials: 'include' }),
    );
  });

  it('shows unsaved-changes notice after clicking "Remover capa" and persists publicCoverMediaId: null on save', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const url = typeof input === 'string' ? input : input.toString();
        const method = init?.method ?? 'GET';

        if (url === '/api/settings' && method === 'GET') {
          return new Response(JSON.stringify(initialSettings), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url === '/api/settings' && method === 'PATCH') {
          const body = JSON.parse(String(init?.body ?? '{}')) as {
            publicCoverMediaId: string | null;
            publicSubtitle: string | null;
            regionCity: string | null;
          };
          const updated: CoupleSettingsDto = {
            publicCoverMediaId: body.publicCoverMediaId,
            publicCoverUrl: body.publicCoverMediaId
              ? `/api/media/${body.publicCoverMediaId}`
              : null,
            publicSubtitle: body.publicSubtitle,
            regionCity: body.regionCity,
          };
          return new Response(JSON.stringify(updated), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(null, { status: 404 });
      });

    const user = userEvent.setup();
    renderPage();

    expect(
      await screen.findByRole('img', { name: 'Prévia da capa pública' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /remover capa/i }));

    expect(
      screen.queryByRole('img', { name: 'Prévia da capa pública' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/usando capa tipográfica padrão/i),
    ).toBeInTheDocument();

    const unsavedNotice = screen.getByRole('status');
    expect(unsavedNotice).toHaveTextContent(/alterações pendentes/i);
    expect(unsavedNotice.className).not.toMatch(/pink/i);
    expect(
      screen.getByText(/alteração na capa ainda não publicada/i),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: /salvar configurações/i }),
    );

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(
        /configurações da vitrine salvas/i,
      );
    });
    expect(screen.queryByText(/alterações pendentes/i)).not.toBeInTheDocument();
    expect(
      screen.queryByText(/alteração na capa ainda não publicada/i),
    ).not.toBeInTheDocument();

    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/settings',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({
          publicCoverMediaId: null,
          publicSubtitle: 'Nossa história em capítulos calmos.',
          regionCity: 'Curitiba, PR',
        }),
      }),
    );
  });

  it('uploads a new cover with scope "public_cover", shows unsaved notice, and saves the uploaded publicCoverMediaId', async () => {
    let uploadedScope: FormDataEntryValue | null = null;
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const url = typeof input === 'string' ? input : input.toString();
        const method = init?.method ?? 'GET';

        if (url === '/api/settings' && method === 'GET') {
          return new Response(
            JSON.stringify({
              publicCoverMediaId: null,
              publicCoverUrl: null,
              publicSubtitle: 'Nosso espaço',
              regionCity: 'São Paulo',
            } satisfies CoupleSettingsDto),
            {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            },
          );
        }
        if (url === '/api/media/upload' && method === 'POST') {
          const formData = init?.body as FormData;
          uploadedScope = formData.get('scope');
          return new Response(
            JSON.stringify({
              id: 'cover-new-2',
              url: '/api/media/cover-new-2',
              mimeType: 'image/jpeg',
              width: 1600,
              height: 900,
              sizeBytes: 42000,
            }),
            {
              status: 201,
              headers: { 'Content-Type': 'application/json' },
            },
          );
        }
        if (url === '/api/settings' && method === 'PATCH') {
          const body = JSON.parse(String(init?.body ?? '{}')) as {
            publicCoverMediaId: string | null;
            publicSubtitle: string | null;
            regionCity: string | null;
          };
          const updated: CoupleSettingsDto = {
            publicCoverMediaId: body.publicCoverMediaId,
            publicCoverUrl: body.publicCoverMediaId
              ? `/api/media/${body.publicCoverMediaId}`
              : null,
            publicSubtitle: body.publicSubtitle,
            regionCity: body.regionCity,
          };
          return new Response(JSON.stringify(updated), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(null, { status: 404 });
      });

    const user = userEvent.setup();
    renderPage();

    expect(
      await screen.findByText(/usando capa tipográfica padrão/i),
    ).toBeInTheDocument();

    const fileInput = screen.getByLabelText(/enviar foto de capa pública/i);
    await user.upload(
      fileInput,
      new File(['cover-bytes'], 'capa.jpg', { type: 'image/jpeg' }),
    );

    const previewImg = await screen.findByRole('img', {
      name: 'Prévia da capa pública',
    });
    expect(previewImg).toHaveAttribute('src', '/api/media/cover-new-2');
    expect(uploadedScope).toBe('public_cover');

    const unsavedNotice = screen.getByRole('status');
    expect(unsavedNotice).toHaveTextContent(/alterações pendentes/i);
    expect(unsavedNotice.className).not.toMatch(/pink/i);

    await user.click(
      screen.getByRole('button', { name: /salvar configurações/i }),
    );

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(
        /configurações da vitrine salvas/i,
      );
    });
    expect(screen.queryByText(/alterações pendentes/i)).not.toBeInTheDocument();

    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/settings',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({
          publicCoverMediaId: 'cover-new-2',
          publicSubtitle: 'Nosso espaço',
          regionCity: 'São Paulo',
        }),
      }),
    );
  });
});
