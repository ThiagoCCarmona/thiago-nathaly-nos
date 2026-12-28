import type { GoalDto, TimelineItemDto } from '@nos/shared';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../context/AuthContext';
import { GoalsSection } from './GoalsSection';

const thiagoUser = {
  id: 'u-thiago',
  username: 'thiago' as const,
  displayName: 'Thiago',
};

const inProgressGoal: GoalDto = {
  id: 'goal-1',
  title: 'Viagem para Gramado',
  description: 'Conhecer a Serra Gaúcha no inverno.',
  category: 'viagens',
  targetDate: '2027-07-15',
  status: 'EM_ANDAMENTO',
  manualProgress: null,
  progress: 50,
  steps: [
    {
      id: 'step-1',
      goalId: 'goal-1',
      title: 'Reservar hotel',
      done: true,
      sortOrder: 0,
    },
    {
      id: 'step-2',
      goalId: 'goal-1',
      title: 'Comprar passagens',
      done: false,
      sortOrder: 1,
    },
  ],
  promotedTimelineItemId: null,
  completedAt: null,
  createdByUserId: thiagoUser.id,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-10T10:00:00.000Z',
};

const completedGoal: GoalDto = {
  id: 'goal-2',
  title: 'Reserva de emergência',
  description: 'Seis meses guardados juntos.',
  category: 'financeiro',
  targetDate: '2026-12-20',
  status: 'CONCLUIDA',
  manualProgress: 100,
  progress: 100,
  steps: [],
  promotedTimelineItemId: null,
  completedAt: '2026-12-20T15:00:00.000Z',
  createdByUserId: thiagoUser.id,
  createdAt: '2026-01-10T10:00:00.000Z',
  updatedAt: '2026-12-20T15:00:00.000Z',
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderGoals() {
  return render(
    <MemoryRouter initialEntries={['/app/nos?tab=metas']}>
      <AuthProvider>
        <GoalsSection />
      </AuthProvider>
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('GoalsSection', () => {
  it('loads goals, creates a goal with steps, toggles a step, and updates progress', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const rawUrl = typeof input === 'string' ? input : input.toString();
        const url = new URL(rawUrl, 'http://localhost');
        const method = init?.method ?? 'GET';

        if (url.pathname === '/api/auth/me') {
          return jsonResponse({ user: thiagoUser });
        }
        if (url.pathname === '/api/goals' && method === 'GET') {
          return jsonResponse({ goals: [inProgressGoal, completedGoal] });
        }
        if (url.pathname === '/api/goals' && method === 'POST') {
          const body = JSON.parse(String(init?.body ?? '{}')) as {
            title: string;
            description?: string | null;
            category?: GoalDto['category'];
            targetDate?: string | null;
            steps?: string[];
          };
          const created: GoalDto = {
            id: 'goal-new',
            title: body.title,
            description: body.description ?? null,
            category: body.category ?? 'outros',
            targetDate: body.targetDate ?? null,
            status: 'EM_ANDAMENTO',
            manualProgress: null,
            progress: 0,
            steps: (body.steps ?? []).map((title, idx) => ({
              id: `step-new-${idx}`,
              goalId: 'goal-new',
              title,
              done: false,
              sortOrder: idx,
            })),
            promotedTimelineItemId: null,
            completedAt: null,
            createdByUserId: thiagoUser.id,
            createdAt: '2026-12-28T12:00:00.000Z',
            updatedAt: '2026-12-28T12:00:00.000Z',
          };
          return jsonResponse(created, 201);
        }
        if (
          url.pathname === '/api/goals/goal-1/steps/step-2' &&
          method === 'PATCH'
        ) {
          const updated: GoalDto = {
            ...inProgressGoal,
            progress: 100,
            steps: [
              inProgressGoal.steps[0]!,
              { ...inProgressGoal.steps[1]!, done: true },
            ],
          };
          return jsonResponse(updated);
        }
        if (url.pathname === '/api/goals/goal-1/steps' && method === 'POST') {
          const body = JSON.parse(String(init?.body ?? '{}')) as {
            title: string;
            sortOrder: number;
          };
          const updated: GoalDto = {
            ...inProgressGoal,
            progress: 67,
            steps: [
              inProgressGoal.steps[0]!,
              { ...inProgressGoal.steps[1]!, done: true },
              {
                id: 'step-3',
                goalId: 'goal-1',
                title: body.title,
                done: false,
                sortOrder: body.sortOrder,
              },
            ],
          };
          return jsonResponse(updated, 201);
        }
        return new Response(null, { status: 404 });
      });

    const user = userEvent.setup();
    renderGoals();

    expect(await screen.findByText('Viagem para Gramado')).toBeInTheDocument();
    expect(screen.getByText('Reserva de emergência')).toBeInTheDocument();

    const gramadoCard = screen
      .getByText('Viagem para Gramado')
      .closest('article') as HTMLElement;
    expect(within(gramadoCard).getByText('50%')).toBeInTheDocument();

    // Toggle step 2
    await user.click(
      within(gramadoCard).getByRole('checkbox', { name: 'Comprar passagens' }),
    );
    expect(await within(gramadoCard).findByText('100%')).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/goals/goal-1/steps/step-2',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ done: true }),
      }),
    );

    // Add a new step using exact schema field "title"
    await user.type(
      within(gramadoCard).getByLabelText(/nova etapa para viagem para gramado/i),
      'Montar roteiro',
    );
    await user.click(
      within(gramadoCard).getByRole('button', { name: /^adicionar$/i }),
    );
    expect(
      await within(gramadoCard).findByText('Montar roteiro'),
    ).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/goals/goal-1/steps',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ title: 'Montar roteiro', sortOrder: 2 }),
      }),
    );

    // Create a new goal with steps
    await user.click(screen.getByRole('button', { name: /nova meta/i }));
    await user.type(screen.getByLabelText(/^título$/i), 'Renovar a varanda');
    await user.selectOptions(screen.getByLabelText(/^categoria$/i), 'casa');
    await user.type(
      screen.getByLabelText(/etapa da meta/i),
      'Escolher plantas',
    );
    await user.click(screen.getByRole('button', { name: /adicionar etapa/i }));
    await user.click(screen.getByRole('button', { name: /criar meta/i }));

    expect(await screen.findByText('Renovar a varanda')).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/goals',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          title: 'Renovar a varanda',
          description: null,
          category: 'casa',
          targetDate: null,
          manualProgress: null,
          steps: ['Escolher plantas'],
        }),
      }),
    );
  });

  it('promotes a completed goal to Timeline and shows "Registrada na Linha do Tempo"', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const rawUrl = typeof input === 'string' ? input : input.toString();
        const url = new URL(rawUrl, 'http://localhost');
        const method = init?.method ?? 'GET';

        if (url.pathname === '/api/auth/me') {
          return jsonResponse({ user: thiagoUser });
        }
        if (url.pathname === '/api/goals' && method === 'GET') {
          return jsonResponse({ goals: [completedGoal] });
        }
        if (
          url.pathname === '/api/goals/goal-2/promote-timeline' &&
          method === 'POST'
        ) {
          const promotedGoal: GoalDto = {
            ...completedGoal,
            promotedTimelineItemId: 'tl-from-goal-2',
          };
          const timelineItem: TimelineItemDto = {
            id: 'tl-from-goal-2',
            author: thiagoUser,
            title: completedGoal.title,
            description: completedGoal.description,
            eventDate: '2026-12-20',
            locationName: null,
            lat: null,
            lng: null,
            media: [],
            isPublic: false,
            createdAt: '2026-12-28T12:00:00.000Z',
          };
          return jsonResponse({ goal: promotedGoal, timelineItem }, 201);
        }
        return new Response(null, { status: 404 });
      });

    const user = userEvent.setup();
    renderGoals();

    expect(
      await screen.findByText('Reserva de emergência'),
    ).toBeInTheDocument();

    const card = screen
      .getByText('Reserva de emergência')
      .closest('article') as HTMLElement;
    await user.click(
      within(card).getByRole('button', {
        name: /registrar na linha do tempo/i,
      }),
    );

    expect(
      await within(card).findByText('Registrada na Linha do Tempo'),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/goals/goal-2/promote-timeline',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ isPublic: false }),
        }),
      );
    });
  });

  it('suppresses empty state on initial fetch error and offers retry', async () => {
    let attempts = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const rawUrl = typeof input === 'string' ? input : input.toString();
      const url = new URL(rawUrl, 'http://localhost');
      if (url.pathname === '/api/auth/me') {
        return jsonResponse({ user: thiagoUser });
      }
      if (url.pathname === '/api/goals') {
        attempts += 1;
        if (attempts === 1) {
          return jsonResponse({ error: 'Falha ao carregar metas' }, 500);
        }
        return jsonResponse({ goals: [inProgressGoal] });
      }
      return new Response(null, { status: 404 });
    });

    const user = userEvent.setup();
    renderGoals();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Falha ao carregar metas');
    expect(alert.className).not.toMatch(/pink/i);
    expect(
      screen.queryByText(/nenhuma meta registrada/i),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText('Viagem para Gramado')).toBeInTheDocument();
  });

  it('suppresses stale goals from previous filter when switching status fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const rawUrl = typeof input === 'string' ? input : input.toString();
      const url = new URL(rawUrl, 'http://localhost');
      if (url.pathname === '/api/auth/me') {
        return jsonResponse({ user: thiagoUser });
      }
      if (url.pathname === '/api/goals') {
        if (url.searchParams.get('status') === 'CONCLUIDA') {
          return jsonResponse({ error: 'Erro ao carregar concluídas' }, 500);
        }
        return jsonResponse({ goals: [inProgressGoal] });
      }
      return new Response(null, { status: 404 });
    });

    const user = userEvent.setup();
    renderGoals();
    expect(await screen.findByText('Viagem para Gramado')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Concluídas' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Erro ao carregar concluídas');
    expect(
      screen.queryByText('Viagem para Gramado'),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Tentar novamente' }),
    ).toBeInTheDocument();
  });
});
