import {
  PRESET_AVATAR_FRAMES,
  type AvatarFrameDto,
  type PartnerAvatarProfile,
} from '@nos/shared';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../context/AuthContext';
import { AvatarStudioPage } from './AvatarStudioPage';

const thiagoUser = {
  id: 'u-thiago',
  username: 'thiago' as const,
  displayName: 'Thiago',
};

const presetOne = PRESET_AVATAR_FRAMES[0]!;

const initialFrames: AvatarFrameDto[] = [
  {
    id: presetOne.id,
    name: presetOne.name,
    isPreset: true,
    config: presetOne.config,
    overlayMediaId: null,
    overlayUrl: null,
    createdAt: '2026-12-28T10:00:00.000Z',
  },
  {
    id: 'frame-custom-1',
    name: 'Minha Moldura',
    isPreset: false,
    config: {
      borderStyle: 'gradient',
      primaryColor: '#FF4D94',
      secondaryColor: '#38BDF8',
      thickness: 4,
      badgeText: 'NÓS',
      badgeBgColor: '#FF4D94',
      badgeTextColor: '#050507',
    },
    overlayMediaId: null,
    overlayUrl: null,
    createdAt: '2026-12-28T11:00:00.000Z',
  },
];

const initialProfiles: PartnerAvatarProfile[] = [
  {
    username: 'thiago',
    displayName: 'Thiago',
    avatarMediaId: 'av-t',
    avatarUrl: '/api/media/av-t',
    activeFrame: null,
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
      if (url === '/api/avatars/profiles' && method === 'GET') {
        return new Response(JSON.stringify({ profiles: initialProfiles }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/avatars/frames' && method === 'GET') {
        return new Response(JSON.stringify({ frames: initialFrames }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/avatars/profiles/nathaly' && method === 'PATCH') {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          activeFrameId?: string | null;
        };
        const chosen =
          initialFrames.find((f) => f.id === body.activeFrameId) ?? null;
        return new Response(
          JSON.stringify({
            ...initialProfiles[1],
            activeFrame: chosen,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/avatars/frames' && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          name: string;
          config: AvatarFrameDto['config'];
          overlayMediaId?: string | null;
        };
        const created: AvatarFrameDto = {
          id: 'frame-custom-new',
          name: body.name,
          isPreset: false,
          config: body.config,
          overlayMediaId: body.overlayMediaId ?? null,
          overlayUrl: null,
          createdAt: '2026-12-28T17:15:00.000Z',
        };
        return new Response(JSON.stringify(created), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/media/upload' && method === 'POST') {
        return new Response(
          JSON.stringify({
            id: 'overlay-media-1',
            url: '/api/media/overlay-media-1',
            width: 512,
            height: 512,
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/avatars/frames/frame-custom-1' && method === 'PATCH') {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          name: string;
          config: AvatarFrameDto['config'];
          overlayMediaId?: string | null;
        };
        const updated: AvatarFrameDto = {
          ...initialFrames[1]!,
          name: body.name,
          config: body.config,
          overlayMediaId: body.overlayMediaId ?? null,
          overlayUrl: body.overlayMediaId
            ? `/api/media/${body.overlayMediaId}`
            : null,
        };
        return new Response(JSON.stringify(updated), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/avatars/frames/frame-custom-1' && method === 'DELETE') {
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(null, { status: 404 });
    });
}

function renderStudio() {
  const fetchSpy = setupFetchMock();
  render(
    <MemoryRouter initialEntries={['/app/hub/avatares']}>
      <AuthProvider>
        <AvatarStudioPage />
      </AuthProvider>
    </MemoryRouter>,
  );
  return fetchSpy;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('AvatarStudioPage', () => {
  it('switches between Thiago and Nathaly tabs and applies a preset frame to Nathaly', async () => {
    const fetchSpy = renderStudio();
    const user = userEvent.setup();

    expect(
      await screen.findByRole('heading', { name: /avatares & molduras/i }),
    ).toBeInTheDocument();

    const nathalyTab = await screen.findByRole('tab', { name: 'Nathaly' });
    await user.click(nathalyTab);
    expect(nathalyTab).toHaveAttribute('aria-selected', 'true');

    const presetCard = screen
      .getByText(presetOne.name)
      .closest('[data-frame-card]') as HTMLElement;
    expect(
      within(presetCard).queryByRole('button', { name: /excluir moldura/i }),
    ).not.toBeInTheDocument();

    await user.click(
      within(presetCard).getByRole('button', { name: /^aplicar$/i }),
    );

    await waitFor(() => {
      expect(
        within(presetCard).getByRole('button', { name: /^ativa$/i }),
      ).toBeInTheDocument();
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/avatars/profiles/nathaly',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ activeFrameId: presetOne.id }),
      }),
    );
  });

  it('creates a custom frame with gradient colors and badge text "T+N"', async () => {
    const fetchSpy = renderStudio();
    const user = userEvent.setup();

    await screen.findByText(presetOne.name);

    await user.type(
      screen.getByLabelText(/nome da moldura/i),
      'Gradiente do Casal',
    );
    await user.selectOptions(
      screen.getByLabelText(/estilo da borda/i),
      'gradient',
    );
    fireEvent.change(screen.getByLabelText(/cor principal/i), {
      target: { value: '#ff4d94' },
    });
    fireEvent.change(screen.getByLabelText(/cor secundária/i), {
      target: { value: '#38bdf8' },
    });
    await user.type(screen.getByLabelText(/texto do selo/i), 'T+N');

    await user.click(screen.getByRole('button', { name: /criar moldura/i }));

    expect(await screen.findByText('Gradiente do Casal')).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/avatars/frames',
      expect.objectContaining({
        method: 'POST',
      }),
    );

    const postCall = fetchSpy.mock.calls.find(
      ([url, init]) =>
        url === '/api/avatars/frames' && init?.method === 'POST',
    );
    const payload = JSON.parse(String(postCall?.[1]?.body ?? '{}')) as {
      name: string;
      config: {
        borderStyle: string;
        primaryColor: string;
        secondaryColor: string;
        badgeText: string;
      };
    };
    expect(payload.name).toBe('Gradiente do Casal');
    expect(payload.config.borderStyle).toBe('gradient');
    expect(payload.config.primaryColor.toLowerCase()).toBe('#ff4d94');
    expect(payload.config.secondaryColor.toLowerCase()).toBe('#38bdf8');
    expect(payload.config.badgeText).toBe('T+N');
  });

  it('deletes a custom frame while preset frames never offer delete', async () => {
    const fetchSpy = renderStudio();
    const user = userEvent.setup();

    await screen.findByText('Minha Moldura');

    const presetCard = screen
      .getByText(presetOne.name)
      .closest('[data-frame-card]') as HTMLElement;
    expect(
      within(presetCard).queryByRole('button', { name: /excluir moldura/i }),
    ).not.toBeInTheDocument();

    const customCard = screen
      .getByText('Minha Moldura')
      .closest('[data-frame-card]') as HTMLElement;
    await user.click(
      within(customCard).getByRole('button', {
        name: /excluir moldura minha moldura/i,
      }),
    );
    await user.click(
      within(customCard).getByRole('button', { name: /^confirmar$/i }),
    );

    await waitFor(() => {
      expect(screen.queryByText('Minha Moldura')).not.toBeInTheDocument();
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/avatars/frames/frame-custom-1',
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('wires WAI-ARIA tabpanel semantics and resets pending crop and delete confirmation on tab switch', async () => {
    renderStudio();
    const user = userEvent.setup();

    const thiagoTab = await screen.findByRole('tab', { name: 'Thiago' });
    const nathalyTab = screen.getByRole('tab', { name: 'Nathaly' });
    expect(thiagoTab).toHaveAttribute('aria-controls', 'panel-avatar-editor');
    expect(nathalyTab).toHaveAttribute('aria-controls', 'panel-avatar-editor');

    const panel = screen.getByRole('tabpanel');
    expect(panel).toHaveAttribute('id', 'panel-avatar-editor');
    expect(panel).toHaveAttribute('aria-labelledby', 'tab-avatar-thiago');

    // Open pending delete confirmation on custom frame
    const customCard = screen
      .getByText('Minha Moldura')
      .closest('[data-frame-card]') as HTMLElement;
    await user.click(
      within(customCard).getByRole('button', {
        name: /excluir moldura minha moldura/i,
      }),
    );
    expect(
      screen.getByRole('group', {
        name: /confirmar exclusão da moldura minha moldura/i,
      }),
    ).toBeInTheDocument();

    // Open pending 1:1 crop editor for Thiago
    const fileInput = screen.getByLabelText(/escolher foto de avatar/i);
    await user.upload(
      fileInput,
      new File(['img'], 'thiago.jpg', { type: 'image/jpeg' }),
    );
    expect(
      await screen.findByRole('heading', { name: /ajustar recorte 1:1/i }),
    ).toBeInTheDocument();

    // Switching to Nathaly closes crop editor and clears pending delete confirmation
    await user.click(nathalyTab);
    expect(nathalyTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveAttribute(
      'aria-labelledby',
      'tab-avatar-nathaly',
    );
    expect(
      screen.queryByRole('heading', { name: /ajustar recorte 1:1/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('group', {
        name: /confirmar exclusão da moldura minha moldura/i,
      }),
    ).not.toBeInTheDocument();
  });

  it('supports zooming out to 0.5x on avatar crop and adjusting PNG overlay scale when editing a custom frame', async () => {
    const fetchSpy = renderStudio();
    const user = userEvent.setup();

    await screen.findByText('Minha Moldura');

    // Open 1:1 crop editor and verify zoom range allows zooming out to 0.5x
    const fileInput = screen.getByLabelText(/escolher foto de avatar/i);
    await user.upload(
      fileInput,
      new File(['img'], 'thiago.jpg', { type: 'image/jpeg' }),
    );
    const zoomSlider = (await screen.findByLabelText(/zoom/i)) as HTMLInputElement;
    expect(zoomSlider.min).toBe('0.5');
    fireEvent.change(zoomSlider, { target: { value: '0.65' } });
    expect(screen.getByText('0.65×')).toBeInTheDocument();

    // Edit existing custom frame, upload PNG overlay, adjust overlayScale, and save via PATCH
    const customCard = screen
      .getByText('Minha Moldura')
      .closest('[data-frame-card]') as HTMLElement;
    await user.click(
      within(customCard).getByRole('button', {
        name: /editar moldura minha moldura/i,
      }),
    );

    const overlayInput = screen.getByLabelText(/enviar png de sobreposição/i);
    await user.upload(
      overlayInput,
      new File(['png'], 'coroa.png', { type: 'image/png' }),
    );

    const scaleSlider = (await screen.findByLabelText(
      /tamanho do png de sobreposição/i,
    )) as HTMLInputElement;
    expect(scaleSlider.min).toBe('0.25');
    expect(scaleSlider.max).toBe('1.8');
    fireEvent.change(scaleSlider, { target: { value: '0.45' } });
    expect(screen.getByText('45%')).toBeInTheDocument();

    // Move PNG mascot via quick preset and fine-tune horizontal/vertical sliders
    await user.click(screen.getByRole('button', { name: /inf\. direita/i }));
    const offsetXSlider = screen.getByLabelText(
      /posição horizontal do png/i,
    ) as HTMLInputElement;
    const offsetYSlider = screen.getByLabelText(
      /posição vertical do png/i,
    ) as HTMLInputElement;
    expect(offsetXSlider.value).toBe('36');
    expect(offsetYSlider.value).toBe('36');

    fireEvent.change(offsetYSlider, { target: { value: '40' } });
    expect(screen.getByText('+40%')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /salvar moldura/i }));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/avatars/frames/frame-custom-1',
        expect.objectContaining({
          method: 'PATCH',
          body: expect.stringContaining('"overlayScale":0.45'),
        }),
      );
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/avatars/frames/frame-custom-1',
        expect.objectContaining({
          method: 'PATCH',
          body: expect.stringContaining('"overlayOffsetX":36'),
        }),
      );
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/avatars/frames/frame-custom-1',
        expect.objectContaining({
          method: 'PATCH',
          body: expect.stringContaining('"overlayOffsetY":40'),
        }),
      );
    });
  });
});
