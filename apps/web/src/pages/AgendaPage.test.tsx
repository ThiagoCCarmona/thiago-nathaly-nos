import type {
  CalendarMonthResponseDto,
  CoupleEventDto,
  GoogleCalendarStatusDto,
} from '@nos/shared';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../context/AuthContext';
import { AgendaPage } from './AgendaPage';

const thiagoUser = {
  id: 'u-thiago',
  username: 'thiago' as const,
  displayName: 'Thiago',
};

const sampleEvent: CoupleEventDto = {
  id: '11111111-1111-4111-8111-111111111111',
  title: 'Cinema a dois',
  description: 'Sala IMAX',
  location: 'Shopping Iguatemi',
  startsAt: '2026-12-18T22:00:00.000Z',
  endsAt: '2026-12-19T00:00:00.000Z',
  allDay: false,
  linkedIdeaId: null,
  createdByUserId: 'u-thiago',
  createdByUsername: 'thiago',
  googleSyncedThiago: true,
  googleSyncedNathaly: false,
  createdAt: '2026-12-01T12:00:00.000Z',
  updatedAt: '2026-12-01T12:00:00.000Z',
};

const baseMonth: CalendarMonthResponseDto = {
  month: '2026-12',
  timezone: 'America/Sao_Paulo',
  windows: {
    weekdayFreeStart: '18:00',
    weekdayFreeEnd: '23:00',
    weekendFreeStart: '09:00',
    weekendFreeEnd: '23:00',
  },
  days: [
    {
      date: '2026-12-12',
      kind: 'free_all_day',
      freeWindows: [{ start: '00:00', end: '24:00' }],
      events: [],
      googleEvents: [],
      counters: [
        {
          id: 'cnt-1',
          title: 'Dias juntos',
          mode: 'count_up',
          referenceDate: '2024-12-12',
          accentColor: 'pink',
          isAnniversary: true,
          anniversaryYears: 2,
        },
      ],
      holidays: [],
      manualBusyBy: [],
    },
    {
      date: '2026-12-15',
      kind: 'free_couple_window',
      freeWindows: [{ start: '18:00', end: '23:00' }],
      events: [],
      googleEvents: [
        {
          id: 'thiago:g-1',
          ownerUsername: 'thiago',
          title: 'Dentista',
          startsAt: '2026-12-15T12:00:00.000Z',
          endsAt: '2026-12-15T13:30:00.000Z',
          allDay: false,
          location: 'Clínica Centro',
          hiddenTitle: false,
        },
      ],
      counters: [],
      holidays: [],
      manualBusyBy: [],
    },
    {
      date: '2026-12-18',
      kind: 'couple_event',
      freeWindows: [
        { start: '00:00', end: '19:00' },
        { start: '21:00', end: '24:00' },
      ],
      events: [sampleEvent],
      googleEvents: [],
      counters: [],
      holidays: [],
      manualBusyBy: [],
    },
    {
      date: '2026-12-20',
      kind: 'busy',
      freeWindows: [],
      events: [],
      googleEvents: [],
      counters: [],
      holidays: [],
      manualBusyBy: ['thiago'],
    },
    {
      date: '2026-12-25',
      kind: 'free_all_day',
      freeWindows: [{ start: '00:00', end: '24:00' }],
      events: [],
      googleEvents: [],
      counters: [],
      holidays: [{ name: 'Natal', source: 'brazil' }],
      manualBusyBy: [],
    },
  ],
  googleWarnings: [],
};

const baseGoogleStatus: GoogleCalendarStatusDto = {
  configured: true,
  partners: [
    { username: 'thiago', connected: true, email: 'thiago@gmail.com' },
    { username: 'nathaly', connected: false, email: null },
  ],
  targetCalendarId: 'primary',
  freebusyCalendarIds: ['primary'],
  shareEventTitles: true,
  calendars: [
    { id: 'primary', summary: 'Principal', primary: true },
    { id: 'work', summary: 'Trabalho', primary: false },
  ],
  calendarsError: false,
  windows: {
    weekdayFreeStart: '18:00',
    weekdayFreeEnd: '23:00',
    weekendFreeStart: '09:00',
    weekendFreeEnd: '23:00',
  },
};

function renderAgenda(
  initialEntry = '/app/hub/agenda',
  redirectToUrl?: (url: string) => void,
) {
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route
            path="/app/hub/agenda"
            element={<AgendaPage redirectToUrl={redirectToUrl} />}
          />
          <Route path="/app/hub" element={<div>Hub</div>} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  );
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('AgendaPage', () => {
  it('loads month & google status, renders color-coded days, and shows selected day free windows and events', async () => {
    vi.setSystemTime(new Date('2026-12-15T15:00:00Z'));
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/auth/me') return jsonResponse({ user: thiagoUser });
      if (url.startsWith('/api/calendar/month')) return jsonResponse(baseMonth);
      if (url === '/api/calendar/google/status') {
        return jsonResponse(baseGoogleStatus);
      }
      return new Response(null, { status: 404 });
    });

    const user = userEvent.setup();
    renderAgenda();

    expect(
      await screen.findByRole('heading', { name: /^agenda$/i }),
    ).toBeInTheDocument();

    // Legend reflects all 4 availability kinds
    const legend = screen.getByRole('list', {
      name: /legenda de disponibilidade/i,
    });
    expect(within(legend).getByText(/dia inteiro livre/i)).toBeInTheDocument();
    expect(within(legend).getByText(/livre na janela/i)).toBeInTheDocument();
    expect(within(legend).getByText(/evento do casal/i)).toBeInTheDocument();
    expect(within(legend).getByText(/^ocupado$/i)).toBeInTheDocument();

    // Color-coded days exist with accessible labels
    const freeAllDayBtn = await screen.findByRole('button', {
      name: /12 de dezembro.*dia inteiro livre/i,
    });
    const freeWindowBtn = screen.getByRole('button', {
      name: /15 de dezembro.*livre na janela/i,
    });
    const eventDayBtn = screen.getByRole('button', {
      name: /18 de dezembro.*evento do casal/i,
    });
    const busyDayBtn = screen.getByRole('button', {
      name: /20 de dezembro.*ocupado/i,
    });

    expect(freeAllDayBtn).toBeInTheDocument();
    expect(freeWindowBtn).toBeInTheDocument();
    expect(eventDayBtn).toBeInTheDocument();
    expect(busyDayBtn).toBeInTheDocument();

    // Default selected day is today (2026-12-15) -> shows dd/mm/yyyy date, free window, and Google appointment
    expect(screen.getByText(/15\/12\/2026/)).toBeInTheDocument();
    expect(screen.getByText('18:00–23:00')).toBeInTheDocument();
    expect(screen.getByText('Dentista')).toBeInTheDocument();
    expect(screen.getByText(/clínica centro/i)).toBeInTheDocument();

    // Select holiday day (2026-12-25): marked Feriado · Natal and remains Dia inteiro livre
    const holidayBtn = screen.getByRole('button', {
      name: /25 de dezembro.*dia inteiro livre.*feriado: natal/i,
    });
    await user.click(holidayBtn);
    expect(await screen.findByText(/feriado · natal/i)).toBeInTheDocument();

    // Select counter anniversary day (2026-12-12)
    await user.click(freeAllDayBtn);
    expect(await screen.findByText('Dias juntos')).toBeInTheDocument();
    expect(screen.getByText(/aniversário de 2 anos/i)).toBeInTheDocument();

    // Select day with couple event
    await user.click(eventDayBtn);
    expect(await screen.findByText('Cinema a dois')).toBeInTheDocument();
    expect(screen.getByText(/shopping iguatemi/i)).toBeInTheDocument();
    expect(screen.getByText(/google thiago/i)).toBeInTheDocument();
  });

  it('prefills event title from ?ideaId&ideaTitle, creates event via POST, shows syncWarnings, and deletes with inline confirmation', async () => {
    vi.setSystemTime(new Date('2026-12-15T15:00:00Z'));
    let currentMonth: CalendarMonthResponseDto = {
      ...baseMonth,
      days: [...baseMonth.days],
    };
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const url = typeof input === 'string' ? input : input.toString();
        const method = init?.method ?? 'GET';
        if (url === '/api/auth/me') return jsonResponse({ user: thiagoUser });
        if (url.startsWith('/api/calendar/month')) {
          return jsonResponse(currentMonth);
        }
        if (url === '/api/calendar/google/status') {
          return jsonResponse(baseGoogleStatus);
        }
        if (url === '/api/calendar/events' && method === 'POST') {
          const payload = JSON.parse(String(init?.body ?? '{}')) as {
            title: string;
            linkedIdeaId?: string;
            startsAt: string;
            endsAt: string;
          };
          expect(payload.title).toBe('Jantar Italiano');
          expect(payload.linkedIdeaId).toBe('idea-42');
          expect(payload.startsAt).toMatch(/(Z|[+-]\d{2}:\d{2})$/);
          expect(payload.endsAt).toMatch(/(Z|[+-]\d{2}:\d{2})$/);
          const created: CoupleEventDto = {
            ...sampleEvent,
            id: '22222222-2222-4222-8222-222222222222',
            title: payload.title,
            linkedIdeaId: payload.linkedIdeaId ?? null,
          };
          currentMonth = {
            ...currentMonth,
            days: currentMonth.days.map((d) =>
              d.date === '2026-12-15'
                ? { ...d, kind: 'couple_event', events: [created] }
                : d,
            ),
          };
          return jsonResponse(
            {
              event: created,
              syncWarnings: [
                'Não foi possível sincronizar com o Google Agenda de Nathaly.',
              ],
            },
            201,
          );
        }
        if (
          url === '/api/calendar/events/22222222-2222-4222-8222-222222222222' &&
          method === 'DELETE'
        ) {
          currentMonth = {
            ...currentMonth,
            days: currentMonth.days.map((d) =>
              d.date === '2026-12-15'
                ? { ...d, kind: 'free_couple_window', events: [] }
                : d,
            ),
          };
          return jsonResponse({ ok: true, syncWarnings: [] });
        }
        return new Response(null, { status: 404 });
      });

    const user = userEvent.setup();
    renderAgenda('/app/hub/agenda?ideaId=idea-42&ideaTitle=Jantar+Italiano');

    const titleInput = await screen.findByLabelText(/título/i);
    expect(titleInput).toHaveValue('Jantar Italiano');
    expect(screen.getByText(/ideia vinculada/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /salvar evento/i }));

    expect(
      await screen.findByText(
        /não foi possível sincronizar com o google agenda de nathaly/i,
      ),
    ).toBeInTheDocument();
    expect(await screen.findByText('Jantar Italiano')).toBeInTheDocument();

    // Inline delete confirmation (zero window.confirm)
    const confirmSpy = vi.spyOn(window, 'confirm');
    const eventRow = screen.getByText('Jantar Italiano').closest('li');
    expect(eventRow).not.toBeNull();
    await user.click(
      within(eventRow as HTMLElement).getByRole('button', {
        name: /excluir/i,
      }),
    );
    await user.click(
      within(eventRow as HTMLElement).getByRole('button', {
        name: /confirmar/i,
      }),
    );

    await waitFor(() => {
      expect(screen.queryByText('Jantar Italiano')).not.toBeInTheDocument();
    });
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/calendar/events/22222222-2222-4222-8222-222222222222',
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('toggles manual busy day, saves couple windows, and renders ?google=connected banner', async () => {
    vi.setSystemTime(new Date('2026-12-15T15:00:00Z'));
    let currentMonth = {
      ...baseMonth,
      days: baseMonth.days.map((d) => ({ ...d })),
    };

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const url = typeof input === 'string' ? input : input.toString();
        const method = init?.method ?? 'GET';
        if (url === '/api/auth/me') return jsonResponse({ user: thiagoUser });
        if (url.startsWith('/api/calendar/month')) {
          return jsonResponse(currentMonth);
        }
        if (url === '/api/calendar/google/status') {
          return jsonResponse(baseGoogleStatus);
        }
        if (
          url === '/api/calendar/manual-busy/2026-12-15' &&
          method === 'PUT'
        ) {
          currentMonth = {
            ...currentMonth,
            days: currentMonth.days.map((d) =>
              d.date === '2026-12-15'
                ? { ...d, kind: 'busy', freeWindows: [], manualBusyBy: ['thiago'] }
                : d,
            ),
          };
          return jsonResponse({ ok: true, date: '2026-12-15' });
        }
        if (
          url === '/api/calendar/manual-busy/2026-12-15' &&
          method === 'DELETE'
        ) {
          currentMonth = {
            ...currentMonth,
            days: currentMonth.days.map((d) =>
              d.date === '2026-12-15'
                ? {
                    ...d,
                    kind: 'free_couple_window',
                    freeWindows: [{ start: '18:00', end: '23:00' }],
                    manualBusyBy: [],
                  }
                : d,
            ),
          };
          return jsonResponse({ ok: true, date: '2026-12-15' });
        }
        if (url === '/api/calendar/windows' && method === 'PATCH') {
          const payload = JSON.parse(String(init?.body ?? '{}'));
          return jsonResponse(payload);
        }
        return new Response(null, { status: 404 });
      });

    const user = userEvent.setup();
    renderAgenda('/app/hub/agenda?google=connected');

    expect(
      await screen.findByText(/google agenda conectado com sucesso/i),
    ).toBeInTheDocument();

    // Mark day busy
    await user.click(
      await screen.findByRole('button', { name: /marcar dia como ocupado/i }),
    );
    expect(
      await screen.findByRole('button', { name: /remover bloqueio manual/i }),
    ).toBeInTheDocument();

    // Remove manual busy
    await user.click(
      screen.getByRole('button', { name: /remover bloqueio manual/i }),
    );
    expect(
      await screen.findByRole('button', { name: /marcar dia como ocupado/i }),
    ).toBeInTheDocument();

    // Update couple windows
    const weekdayStart = screen.getByLabelText(/dias úteis.*início/i);
    await user.clear(weekdayStart);
    await user.type(weekdayStart, '19:00');
    await user.click(screen.getByRole('button', { name: /salvar janelas/i }));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/calendar/windows',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({
            weekdayFreeStart: '19:00',
            weekdayFreeEnd: '23:00',
            weekendFreeStart: '09:00',
            weekendFreeEnd: '23:00',
          }),
        }),
      );
    });
  });

  it('suppresses empty grid on initial month fetch error and recovers on retry', async () => {
    vi.setSystemTime(new Date('2026-12-15T15:00:00Z'));
    let monthAttempts = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/auth/me') return jsonResponse({ user: thiagoUser });
      if (url.startsWith('/api/calendar/month')) {
        monthAttempts += 1;
        if (monthAttempts === 1) {
          return jsonResponse({ error: 'Falha ao carregar agenda' }, 500);
        }
        return jsonResponse(baseMonth);
      }
      if (url === '/api/calendar/google/status') {
        return jsonResponse(baseGoogleStatus);
      }
      return new Response(null, { status: 404 });
    });

    const user = userEvent.setup();
    renderAgenda();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/falha ao carregar agenda/i);
    expect(alert.className).not.toMatch(/pink/i);
    expect(
      screen.queryByRole('button', { name: /15 de dezembro/i }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /tentar novamente/i }));
    expect(
      await screen.findByRole('button', { name: /15 de dezembro/i }),
    ).toBeInTheDocument();
  });

  it('saves Google calendar preferences, disconnects with inline confirmation, triggers refresh=1, and shows ?google=error banner', async () => {
    vi.setSystemTime(new Date('2026-12-15T15:00:00Z'));
    let currentStatus: GoogleCalendarStatusDto = { ...baseGoogleStatus };
    const monthRefreshFlags: string[] = [];

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const url = typeof input === 'string' ? input : input.toString();
        const method = init?.method ?? 'GET';
        if (url === '/api/auth/me') return jsonResponse({ user: thiagoUser });
        if (url.startsWith('/api/calendar/month')) {
          const parsed = new URL(url, 'http://localhost');
          monthRefreshFlags.push(parsed.searchParams.get('refresh') ?? '0');
          return jsonResponse(baseMonth);
        }
        if (url === '/api/calendar/google/status') {
          return jsonResponse(currentStatus);
        }
        if (
          url === '/api/calendar/google/preferences' &&
          method === 'PATCH'
        ) {
          const payload = JSON.parse(String(init?.body ?? '{}')) as {
            targetCalendarId: string;
            freebusyCalendarIds: string[];
            shareEventTitles?: boolean;
          };
          currentStatus = {
            ...currentStatus,
            targetCalendarId: payload.targetCalendarId,
            freebusyCalendarIds: payload.freebusyCalendarIds,
            shareEventTitles:
              payload.shareEventTitles ?? currentStatus.shareEventTitles,
          };
          return jsonResponse(currentStatus);
        }
        if (url === '/api/calendar/google' && method === 'DELETE') {
          currentStatus = {
            ...currentStatus,
            partners: currentStatus.partners.map((p) =>
              p.username === 'thiago'
                ? { ...p, connected: false, email: null }
                : p,
            ),
            targetCalendarId: null,
            freebusyCalendarIds: [],
            calendars: [],
          };
          return jsonResponse({ ok: true });
        }
        return new Response(null, { status: 404 });
      });

    const user = userEvent.setup();
    renderAgenda('/app/hub/agenda?google=error');

    const errorAlert = await screen.findByRole('alert');
    expect(errorAlert).toHaveTextContent(
      /não foi possível concluir a conexão com o google agenda/i,
    );
    expect(errorAlert.className).not.toMatch(/pink/i);

    await user.click(
      await screen.findByRole('button', { name: /atualizar disponibilidade/i }),
    );
    await waitFor(() => {
      expect(monthRefreshFlags).toContain('1');
    });

    await user.selectOptions(
      await screen.findByLabelText(/agenda destino/i),
      'work',
    );
    await user.click(screen.getByRole('checkbox', { name: /trabalho/i }));
    await user.click(
      screen.getByRole('checkbox', {
        name: /mostrar títulos dos meus compromissos/i,
      }),
    );
    await user.click(
      screen.getByRole('button', { name: /salvar preferências/i }),
    );

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/calendar/google/preferences',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({
            targetCalendarId: 'work',
            freebusyCalendarIds: ['primary', 'work'],
            shareEventTitles: false,
          }),
        }),
      );
    });

    const confirmSpy = vi.spyOn(window, 'confirm');
    await user.click(
      screen.getByRole('button', { name: /desconectar google agenda/i }),
    );
    await user.click(
      screen.getByRole('button', { name: /confirmar desconexão/i }),
    );

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/calendar/google',
        expect.objectContaining({ method: 'DELETE' }),
      );
    });
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(
      await screen.findByRole('button', { name: /conectar google agenda/i }),
    ).toBeInTheDocument();
  });

  it('never blanks out newly selected month when an event mutation finishes after switching months', async () => {
    vi.setSystemTime(new Date('2026-12-15T15:00:00Z'));
    let resolvePost!: (res: Response) => void;
    const postPromise = new Promise<Response>((resolve) => {
      resolvePost = resolve;
    });

    const janMonth: CalendarMonthResponseDto = {
      ...baseMonth,
      month: '2027-01',
      days: [
        {
          date: '2027-01-01',
          kind: 'free_all_day',
          freeWindows: [{ start: '00:00', end: '24:00' }],
          events: [],
          googleEvents: [],
          counters: [],
          holidays: [{ name: 'Confraternização Universal', source: 'brazil' }],
          manualBusyBy: [],
        },
      ],
    };

    const monthRequested: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';
      if (url === '/api/auth/me') return jsonResponse({ user: thiagoUser });
      if (url.startsWith('/api/calendar/month')) {
        const parsed = new URL(url, 'http://localhost');
        const m = parsed.searchParams.get('month') ?? '2026-12';
        monthRequested.push(m);
        return jsonResponse(m === '2027-01' ? janMonth : baseMonth);
      }
      if (url === '/api/calendar/google/status') {
        return jsonResponse(baseGoogleStatus);
      }
      if (url === '/api/calendar/events' && method === 'POST') {
        return postPromise;
      }
      return new Response(null, { status: 404 });
    });

    const user = userEvent.setup();
    renderAgenda('/app/hub/agenda?ideaId=idea-99&ideaTitle=Brunch+de+Sabado');

    expect(
      await screen.findByRole('button', { name: /15 de dezembro/i }),
    ).toBeInTheDocument();

    // Start creating an event while on December 2026
    await user.click(screen.getByRole('button', { name: /salvar evento/i }));

    // Switch to January 2027 while POST is still in flight
    await user.click(screen.getByRole('button', { name: /próximo mês/i }));
    expect(
      await screen.findByRole('button', {
        name: /1 de janeiro.*dia inteiro livre/i,
      }),
    ).toBeInTheDocument();

    const callsBeforeResolve = monthRequested.filter(
      (m) => m === '2026-12',
    ).length;

    // Resolve the stale December POST
    resolvePost(
      jsonResponse(
        {
          event: { ...sampleEvent, title: 'Brunch de Sabado' },
          syncWarnings: [],
        },
        201,
      ),
    );

    await waitFor(() => {
      expect(
        screen.queryByRole('button', { name: /salvar evento/i }),
      ).not.toBeInTheDocument();
    });

    // January remains loaded with its availability dot and selected-day panel,
    // and December is not re-requested after switching.
    expect(
      await screen.findByRole('button', {
        name: /1 de janeiro.*dia inteiro livre/i,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('region', { name: /detalhes do dia selecionado/i }),
    ).toBeInTheDocument();
    expect(
      monthRequested.filter((m) => m === '2026-12').length,
    ).toBe(callsBeforeResolve);
  });

  it('maps Google "primary" alias to the primary calendar id and preserves empty freebusyCalendarIds', async () => {
    vi.setSystemTime(new Date('2026-12-15T15:00:00Z'));
    const aliasStatus: GoogleCalendarStatusDto = {
      configured: true,
      partners: [
        { username: 'thiago', connected: true, email: 'thiago@gmail.com' },
        { username: 'nathaly', connected: false, email: null },
      ],
      targetCalendarId: 'primary',
      freebusyCalendarIds: ['primary'],
      shareEventTitles: true,
      calendars: [
        { id: 'thiago@gmail.com', summary: 'Minha Agenda', primary: true },
        { id: 'work@group.calendar.google.com', summary: 'Trabalho', primary: false },
      ],
      calendarsError: false,
      windows: baseGoogleStatus.windows,
    };

    let currentStatus: GoogleCalendarStatusDto = aliasStatus;
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const url = typeof input === 'string' ? input : input.toString();
        const method = init?.method ?? 'GET';
        if (url === '/api/auth/me') return jsonResponse({ user: thiagoUser });
        if (url.startsWith('/api/calendar/month')) return jsonResponse(baseMonth);
        if (url === '/api/calendar/google/status') {
          return jsonResponse(currentStatus);
        }
        if (
          url === '/api/calendar/google/preferences' &&
          method === 'PATCH'
        ) {
          const payload = JSON.parse(String(init?.body ?? '{}')) as {
            targetCalendarId: string;
            freebusyCalendarIds: string[];
            shareEventTitles?: boolean;
          };
          currentStatus = {
            ...currentStatus,
            targetCalendarId: payload.targetCalendarId,
            freebusyCalendarIds: payload.freebusyCalendarIds,
            shareEventTitles:
              payload.shareEventTitles ?? currentStatus.shareEventTitles,
          };
          return jsonResponse(currentStatus);
        }
        return new Response(null, { status: 404 });
      });

    const user = userEvent.setup();
    renderAgenda();

    const targetSelect = (await screen.findByLabelText(
      /agenda destino/i,
    )) as HTMLSelectElement;
    expect(targetSelect.value).toBe('thiago@gmail.com');

    const primaryCheckbox = screen.getByRole('checkbox', {
      name: /minha agenda/i,
    });
    expect(primaryCheckbox).toBeChecked();

    // Uncheck primary so freebusyCalendarIds becomes [] and save
    await user.click(primaryCheckbox);
    expect(primaryCheckbox).not.toBeChecked();
    await user.click(
      screen.getByRole('button', { name: /salvar preferências/i }),
    );

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/calendar/google/preferences',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({
            targetCalendarId: 'thiago@gmail.com',
            freebusyCalendarIds: [],
            shareEventTitles: true,
          }),
        }),
      );
    });

    // Stays unchecked after server responds with freebusyCalendarIds: []
    expect(primaryCheckbox).not.toBeChecked();
  });

  it('rejects all-day events with endDate before startDate and enforces min-h-[44px] on Desvincular', async () => {
    vi.setSystemTime(new Date('2026-12-15T15:00:00Z'));
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url === '/api/auth/me') return jsonResponse({ user: thiagoUser });
        if (url.startsWith('/api/calendar/month')) return jsonResponse(baseMonth);
        if (url === '/api/calendar/google/status') {
          return jsonResponse(baseGoogleStatus);
        }
        return new Response(null, { status: 404 });
      });

    const user = userEvent.setup();
    renderAgenda('/app/hub/agenda?ideaId=idea-7&ideaTitle=Viagem+de+Fim+de+Semana');

    const unlinkButton = await screen.findByRole('button', {
      name: /desvincular/i,
    });
    expect(unlinkButton.className).toMatch(/min-h-\[44px\]/);

    await user.click(screen.getByRole('checkbox', { name: /dia inteiro/i }));
    const endDateInput = screen.getByLabelText(/data de término/i);
    await user.clear(endDateInput);
    await user.type(endDateInput, '10/12/2026');

    await user.click(screen.getByRole('button', { name: /salvar evento/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      /data de término não pode ser anterior ao início/i,
    );
    expect(
      fetchSpy.mock.calls.some(([input, init]) => {
        const url = typeof input === 'string' ? input : input.toString();
        return url === '/api/calendar/events' && init?.method === 'POST';
      }),
    ).toBe(false);
  });

  it('shows neutral fallback alert with retry and reconnect actions when connected Google calendars fail to load', async () => {
    vi.setSystemTime(new Date('2026-12-15T15:00:00Z'));
    let statusCalls = 0;
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url === '/api/auth/me') return jsonResponse({ user: thiagoUser });
        if (url.startsWith('/api/calendar/month')) return jsonResponse(baseMonth);
        if (url === '/api/calendar/google/status') {
          statusCalls += 1;
          return jsonResponse({
            ...baseGoogleStatus,
            calendars: [],
            calendarsError: true,
          });
        }
        if (url === '/api/calendar/google/auth-url') {
          return jsonResponse({ url: 'https://accounts.google.com/o/oauth2/auth' });
        }
        return new Response(null, { status: 404 });
      });

    const redirectSpy = vi.fn();
    const user = userEvent.setup();
    renderAgenda('/app/hub/agenda', redirectSpy);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      /não foi possível carregar suas agendas do google/i,
    );
    expect(alert.className).not.toMatch(/pink/i);

    const retryButton = within(alert).getByRole('button', {
      name: /tentar novamente/i,
    });
    const reconnectButton = within(alert).getByRole('button', {
      name: /reconectar google agenda/i,
    });

    await user.click(retryButton);
    await waitFor(() => {
      expect(statusCalls).toBe(2);
    });

    await user.click(reconnectButton);
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/calendar/google/auth-url',
        expect.anything(),
      );
      expect(redirectSpy).toHaveBeenCalledWith(
        'https://accounts.google.com/o/oauth2/auth',
      );
    });
  });
});
