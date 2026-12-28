import type { PublicShowcaseDto } from '@nos/shared';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../context/AuthContext';
import { PublicHomePage } from './PublicHomePage';

const showcaseFixture: PublicShowcaseDto = {
  publicCoverUrl: '/api/media/public-cover-1',
  publicSubtitle: 'Nossos dias favoritos, sem pressa.',
  counters: [
    {
      id: 'c-1',
      title: 'Dias juntos',
      mode: 'count_up',
      referenceDate: '2023-08-01',
      accentColor: 'pink',
      isPublic: true,
      sortOrder: 0,
      days: 1245,
      updatedAt: '2026-12-28T12:00:00.000Z',
    },
    {
      id: 'c-2',
      title: 'Próxima viagem',
      mode: 'countdown',
      referenceDate: '2027-02-14',
      accentColor: 'blue',
      isPublic: true,
      sortOrder: 1,
      days: 48,
      updatedAt: '2026-12-28T12:00:00.000Z',
    },
  ],
  posts: [
    {
      id: 'p-1',
      authorDisplayName: 'Nathaly',
      content: 'Pôr do sol na praia de sábado.',
      media: [
        {
          id: 'm-1',
          url: '/api/media/m-1',
          width: 1200,
          height: 900,
        },
      ],
      likeCount: 3,
      likedByMe: false,
      createdAt: '2026-12-20T18:30:00.000Z',
    },
  ],
  timeline: [
    {
      id: 't-1',
      authorDisplayName: 'Thiago',
      title: 'Primeira viagem juntos',
      description: 'Um fim de semana incrível na serra.',
      eventDate: '2024-05-12',
      locationName: 'Campos do Jordão',
      lat: null,
      lng: null,
      media: [],
      createdAt: '2026-12-01T10:00:00.000Z',
    },
  ],
};

function renderPublicHome(showcase: PublicShowcaseDto = showcaseFixture) {
  const fetchSpy = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/auth/me') {
        return new Response(JSON.stringify({ error: 'Não autenticado' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/public/showcase') {
        return new Response(JSON.stringify(showcase), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/posts/p-1/like' && init?.method === 'POST') {
        return new Response(JSON.stringify({ liked: true, likeCount: 4 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(null, { status: 404 });
    });

  const result = render(
    <MemoryRouter initialEntries={['/']}>
      <AuthProvider>
        <PublicHomePage />
      </AuthProvider>
    </MemoryRouter>,
  );

  return { fetchSpy, container: result.container };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('PublicHomePage', () => {
  it('fetches public showcase, renders cover image without private avatars, and displays 4-digit counter', async () => {
    const { fetchSpy } = renderPublicHome();

    const coverImg = await screen.findByRole('img', {
      name: /capa pública de thiago e nathaly/i,
    });
    expect(coverImg).toHaveAttribute('src', '/api/media/public-cover-1');
    expect(
      screen.getByText('Nossos dias favoritos, sem pressa.'),
    ).toBeInTheDocument();

    // Must never render private avatar images on /
    expect(
      screen.queryByRole('img', { name: /avatar/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('img', { name: /moldura/i }),
    ).not.toBeInTheDocument();

    // 4-digit counter fits cleanly
    expect(screen.getByText('1245')).toBeInTheDocument();
    expect(screen.getByText('Dias juntos')).toBeInTheDocument();
    expect(screen.getByText('Pôr do sol na praia de sábado.')).toBeInTheDocument();

    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/public/showcase',
      expect.objectContaining({ credentials: 'include' }),
    );
  });

  it('renders monogram fallback with zero img tags when publicCoverUrl is null', async () => {
    const { container } = renderPublicHome({
      ...showcaseFixture,
      publicCoverUrl: null,
      posts: [],
    });

    await screen.findByText('1245');
    expect(container.querySelectorAll('img')).toHaveLength(0);
    const cover = screen.getByRole('region', { name: /capa pública do casal/i });
    expect(within(cover).queryByRole('img')).not.toBeInTheDocument();
    expect(within(cover).getByText('T')).toBeInTheDocument();
    expect(within(cover).getByText('N')).toBeInTheDocument();
  });

  it('toggles public post like optimistically and reconciles with server response', async () => {
    const { fetchSpy } = renderPublicHome();
    const user = userEvent.setup();

    const likeButton = await screen.findByRole('button', {
      name: /curtir post de nathaly/i,
    });
    expect(likeButton).toHaveAttribute('aria-pressed', 'false');
    expect(likeButton).toHaveTextContent('3');

    await user.click(likeButton);

    await waitFor(() => {
      expect(likeButton).toHaveAttribute('aria-pressed', 'true');
      expect(likeButton).toHaveTextContent('4');
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/posts/p-1/like',
      expect.objectContaining({ method: 'POST', credentials: 'include' }),
    );
  });

  it('switches between Posts and Linha do Tempo tabs via click and ArrowRight key with WAI-ARIA wiring', async () => {
    renderPublicHome();
    const user = userEvent.setup();

    const postsTab = await screen.findByRole('tab', { name: 'Posts' });
    const timelineTab = screen.getByRole('tab', { name: 'Linha do Tempo' });

    expect(postsTab).toHaveAttribute('aria-selected', 'true');
    expect(postsTab).toHaveAttribute('aria-controls', 'panel-public-posts');
    expect(timelineTab).toHaveAttribute('aria-selected', 'false');
    expect(timelineTab).toHaveAttribute(
      'aria-controls',
      'panel-public-timeline',
    );

    // Move to Linha do Tempo via ArrowRight keyboard interaction
    postsTab.focus();
    await user.keyboard('{ArrowRight}');

    expect(timelineTab).toHaveAttribute('aria-selected', 'true');
    expect(timelineTab).toHaveFocus();
    const timelinePanel = screen.getByRole('tabpanel');
    expect(timelinePanel).toHaveAttribute(
      'aria-labelledby',
      timelineTab.getAttribute('id'),
    );
    expect(screen.getByText('Primeira viagem juntos')).toBeInTheDocument();
    expect(screen.getByText('Campos do Jordão')).toBeInTheDocument();

    // Switch back via click
    await user.click(postsTab);
    expect(postsTab).toHaveAttribute('aria-selected', 'true');
    expect(
      screen.getByText('Pôr do sol na praia de sábado.'),
    ).toBeInTheDocument();
  });
});
