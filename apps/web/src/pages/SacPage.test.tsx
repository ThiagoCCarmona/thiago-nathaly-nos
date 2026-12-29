import type {
  SacCategorySummary,
  SacTicketDetailDto,
  SacTicketDto,
  SacTriageResponseDto,
} from '@nos/shared';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../context/AuthContext';
import { SacPage } from './SacPage';

const thiagoUser = {
  id: 'u-thiago',
  username: 'thiago' as const,
  displayName: 'Thiago',
};

const nathalyUser = {
  id: 'u-nathaly',
  username: 'nathaly' as const,
  displayName: 'Nathaly',
};

const openedByThiagoRespondedTicket: SacTicketDto = {
  id: '11111111-1111-4111-8111-111111111111',
  protocolCode: 'SAC-2026-0001',
  complainantId: thiagoUser.id,
  complainantUsername: 'thiago',
  complainantDisplayName: 'Thiago',
  respondentId: nathalyUser.id,
  respondentUsername: 'nathaly',
  respondentDisplayName: 'Nathaly',
  category: 'pontualidade',
  severity: 'moderado',
  summary: 'Atraso de 25 minutos para o jantar',
  details: 'Combinamos às 20h e saímos às 20h25 sem aviso prévio.',
  expectedResolution: 'Avisar com antecedência quando houver imprevisto.',
  incidentDate: '2026-12-27',
  status: 'RESPONDIDA',
  createdAt: '2026-12-27T23:00:00.000Z',
  updatedAt: '2026-12-28T00:10:00.000Z',
};

const openedByThiagoOpenTicket: SacTicketDto = {
  id: '22222222-2222-4222-8222-222222222222',
  protocolCode: 'SAC-2026-0002',
  complainantId: thiagoUser.id,
  complainantUsername: 'thiago',
  complainantDisplayName: 'Thiago',
  respondentId: nathalyUser.id,
  respondentUsername: 'nathaly',
  respondentDisplayName: 'Nathaly',
  category: 'comunicacao',
  severity: 'leve',
  summary: 'Esqueceu de avisar que chegou em casa',
  details: 'Fiquei esperando confirmação depois da carona.',
  expectedResolution: 'Mandar uma mensagem rápida ao chegar.',
  incidentDate: '2026-12-28',
  status: 'ABERTA',
  createdAt: '2026-12-28T02:00:00.000Z',
  updatedAt: '2026-12-28T02:00:00.000Z',
};

const improvementAgainstThiagoTicket: SacTicketDto = {
  id: '33333333-3333-4333-8333-333333333333',
  protocolCode: 'SAC-2026-0003',
  complainantId: nathalyUser.id,
  complainantUsername: 'nathaly',
  complainantDisplayName: 'Nathaly',
  respondentId: thiagoUser.id,
  respondentUsername: 'thiago',
  respondentDisplayName: 'Thiago',
  category: 'atencao_carinho',
  severity: 'grave',
  summary: 'Celular na mesa durante o filme',
  details: 'Respondeu mensagens de trabalho na metade da sessão.',
  expectedResolution: 'Deixar o celular no modo não perturbe durante encontros.',
  incidentDate: '2026-12-26',
  status: 'ABERTA',
  createdAt: '2026-12-26T22:00:00.000Z',
  updatedAt: '2026-12-26T22:00:00.000Z',
};

const improvementSummaryFixture: SacCategorySummary[] = [
  {
    category: 'atencao_carinho',
    total: 3,
    openCount: 1,
    resolvedCount: 2,
  },
  {
    category: 'pontualidade',
    total: 1,
    openCount: 0,
    resolvedCount: 1,
  },
];

function makeDetail(
  ticket: SacTicketDto,
  overrides: Partial<SacTicketDetailDto> = {},
): SacTicketDetailDto {
  return {
    ticket,
    messages: [],
    history: [
      {
        id: `hist-${ticket.id}-1`,
        ticketId: ticket.id,
        fromStatus: null,
        toStatus: 'ABERTA',
        changedByUserId: ticket.complainantId,
        changedByUsername: ticket.complainantUsername,
        note: null,
        createdAt: ticket.createdAt,
      },
    ],
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderSac(initialEntry = '/app/hub/sac') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <AuthProvider>
        <Routes>
          <Route path="/app/hub/sac" element={<SacPage />} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('SacPage', () => {
  it('supports WAI-ARIA tab keyboard navigation across the 3 SAC tabs', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = new URL(
        typeof input === 'string' ? input : input.toString(),
        'http://localhost',
      );
      if (url.pathname === '/api/auth/me') {
        return jsonResponse({ user: thiagoUser });
      }
      if (url.pathname === '/api/sac/tickets') {
        return jsonResponse({ tickets: [], improvementSummary: [] });
      }
      return new Response(null, { status: 404 });
    });

    const user = userEvent.setup();
    renderSac();

    const abrirTab = await screen.findByRole('tab', {
      name: /abrir reclamação/i,
    });
    const protocolosTab = screen.getByRole('tab', {
      name: /meus protocolos/i,
    });
    const melhoriasTab = screen.getByRole('tab', {
      name: /pontos de melhoria/i,
    });

    expect(abrirTab).toHaveAttribute('aria-selected', 'true');
    expect(abrirTab).toHaveAttribute('aria-controls', 'sac-panel-abrir');
    expect(
      screen.getByRole('tabpanel', { name: /abrir reclamação/i }),
    ).toBeInTheDocument();

    abrirTab.focus();
    await user.keyboard('{ArrowRight}');
    expect(protocolosTab).toHaveFocus();
    expect(protocolosTab).toHaveAttribute('aria-selected', 'true');

    await user.keyboard('{End}');
    expect(melhoriasTab).toHaveFocus();
    expect(melhoriasTab).toHaveAttribute('aria-selected', 'true');

    await user.keyboard('{Home}');
    expect(abrirTab).toHaveFocus();
    expect(abrirTab).toHaveAttribute('aria-selected', 'true');

    await user.keyboard('{ArrowLeft}');
    expect(melhoriasTab).toHaveFocus();
    expect(melhoriasTab).toHaveAttribute('aria-selected', 'true');
  });

  it('runs Gemini triage, displays Cartão de Confirmação Formal, creates protocol, and renders SAC-2026-0001', async () => {
    const createdDetail = makeDetail({
      ...openedByThiagoOpenTicket,
      id: '44444444-4444-4444-8444-444444444444',
      protocolCode: 'SAC-2026-0001',
      category: 'pontualidade',
      severity: 'moderado',
      summary: 'Atraso de 25 minutos para o jantar',
      details: 'Combinamos às 20h e saímos às 20h25 sem aviso.',
      expectedResolution: 'Avisar se for atrasar mais de 10 minutos.',
      incidentDate: '2026-12-27',
    });

    const triageResponse: SacTriageResponseDto = {
      reply:
        'Registrado com o devido rigor protocolar. Revise o resumo formal abaixo e confirme a abertura.',
      readyToConfirm: true,
      missingFields: [],
      draft: {
        category: 'pontualidade',
        severity: 'moderado',
        summary: 'Atraso de 25 minutos para o jantar',
        details: 'Combinamos às 20h e saímos às 20h25 sem aviso.',
        expectedResolution: 'Avisar se for atrasar mais de 10 minutos.',
        incidentDate: '2026-12-27',
      },
    };

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const url = new URL(
          typeof input === 'string' ? input : input.toString(),
          'http://localhost',
        );
        const method = init?.method ?? 'GET';

        if (url.pathname === '/api/auth/me') {
          return jsonResponse({ user: thiagoUser });
        }
        if (url.pathname === '/api/sac/triage' && method === 'POST') {
          return jsonResponse(triageResponse);
        }
        if (url.pathname === '/api/sac/tickets' && method === 'POST') {
          return jsonResponse(createdDetail, 201);
        }
        if (url.pathname === '/api/sac/tickets' && method === 'GET') {
          return jsonResponse({
            tickets: [createdDetail.ticket],
            improvementSummary: [],
          });
        }
        return new Response(null, { status: 404 });
      });

    const user = userEvent.setup();
    renderSac();

    const chatInput = await screen.findByLabelText(/descreva o ocorrido/i);
    await user.type(
      chatInput,
      'A gente combinou de jantar às 20h ontem e saímos às 20h25 sem aviso. Queria que me avisasse antes.',
    );
    await user.click(
      screen.getByRole('button', { name: /enviar para triagem/i }),
    );

    expect(
      await screen.findByText(/registrado com o devido rigor protocolar/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /cartão de confirmação formal/i }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/^resumo$/i)).toHaveValue(
      'Atraso de 25 minutos para o jantar',
    );
    expect(screen.getByLabelText(/^data do ocorrido$/i)).toHaveValue(
      '27/12/2026',
    );

    await user.click(
      screen.getByRole('button', { name: /confirmar e protocolar/i }),
    );

    expect(await screen.findByText('SAC-2026-0001')).toBeInTheDocument();
    expect(
      screen.getByRole('tab', { name: /meus protocolos/i }),
    ).toHaveAttribute('aria-selected', 'true');

    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/sac/triage',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          turns: [
            {
              role: 'user',
              content:
                'A gente combinou de jantar às 20h ontem e saímos às 20h25 sem aviso. Queria que me avisasse antes.',
            },
          ],
        }),
      }),
    );

    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/sac/tickets',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          category: 'pontualidade',
          severity: 'moderado',
          summary: 'Atraso de 25 minutos para o jantar',
          details: 'Combinamos às 20h e saímos às 20h25 sem aviso.',
          expectedResolution: 'Avisar se for atrasar mais de 10 minutos.',
          incidentDate: '2026-12-27',
          rawTranscript: [
            {
              role: 'user',
              content:
                'A gente combinou de jantar às 20h ontem e saímos às 20h25 sem aviso. Queria que me avisasse antes.',
            },
            {
              role: 'assistant',
              content: triageResponse.reply,
            },
          ],
        }),
      }),
    );
  });

  it('in Pontos de Melhoria renders category summary, inserts AI reply draft with aiAssisted=true, resets when cleared, and hides complainant status buttons', async () => {
    const initialDetail = makeDetail(improvementAgainstThiagoTicket);
    const updatedDetail = makeDetail(
      {
        ...improvementAgainstThiagoTicket,
        status: 'RESPONDIDA',
        updatedAt: '2026-12-28T15:00:00.000Z',
      },
      {
        messages: [
          {
            id: 'msg-ai-1',
            ticketId: improvementAgainstThiagoTicket.id,
            senderId: thiagoUser.id,
            senderUsername: 'thiago',
            senderDisplayName: 'Thiago',
            body: 'Peço desculpas sinceras. No próximo filme o celular fica no modo não perturbe.',
            aiAssisted: true,
            createdAt: '2026-12-28T15:00:00.000Z',
          },
        ],
        history: [
          ...initialDetail.history,
          {
            id: 'hist-auto-1',
            ticketId: improvementAgainstThiagoTicket.id,
            fromStatus: 'ABERTA',
            toStatus: 'RESPONDIDA',
            changedByUserId: thiagoUser.id,
            changedByUsername: 'thiago',
            note: null,
            createdAt: '2026-12-28T15:00:00.000Z',
          },
        ],
      },
    );

    let sentAiDraft = false;
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const url = new URL(
          typeof input === 'string' ? input : input.toString(),
          'http://localhost',
        );
        const method = init?.method ?? 'GET';

        if (url.pathname === '/api/auth/me') {
          return jsonResponse({ user: thiagoUser });
        }
        if (url.pathname === '/api/sac/tickets' && method === 'GET') {
          return jsonResponse({
            tickets: [
              sentAiDraft
                ? updatedDetail.ticket
                : improvementAgainstThiagoTicket,
            ],
            improvementSummary: improvementSummaryFixture,
          });
        }
        if (
          url.pathname ===
            `/api/sac/tickets/${improvementAgainstThiagoTicket.id}` &&
          method === 'GET'
        ) {
          return jsonResponse(sentAiDraft ? updatedDetail : initialDetail);
        }
        if (
          url.pathname ===
            `/api/sac/tickets/${improvementAgainstThiagoTicket.id}/ai-reply` &&
          method === 'POST'
        ) {
          return jsonResponse({
            drafts: [
              'Peço desculpas sinceras. No próximo filme o celular fica no modo não perturbe.',
              'Reconheço a falha no protocolo de atenção e vou compensar na sexta.',
            ],
          });
        }
        if (
          url.pathname ===
            `/api/sac/tickets/${improvementAgainstThiagoTicket.id}/messages` &&
          method === 'POST'
        ) {
          const body = JSON.parse(String(init?.body ?? '{}')) as {
            body: string;
            aiAssisted?: boolean;
          };
          sentAiDraft = true;
          return jsonResponse(
            {
              message: {
                id: body.aiAssisted ? 'msg-ai-1' : 'msg-manual-2',
                ticketId: improvementAgainstThiagoTicket.id,
                senderId: thiagoUser.id,
                senderUsername: 'thiago',
                senderDisplayName: 'Thiago',
                body: body.body,
                aiAssisted: Boolean(body.aiAssisted),
                createdAt: '2026-12-28T15:00:00.000Z',
              },
              ticket: updatedDetail.ticket,
            },
            201,
          );
        }
        return new Response(null, { status: 404 });
      });

    const user = userEvent.setup();
    renderSac('/app/hub/sac?tab=melhorias');

    const summaryRegion = await screen.findByRole('region', {
      name: /resumo por categoria/i,
    });
    expect(
      within(summaryRegion).getByText('Atenção e carinho'),
    ).toBeInTheDocument();
    expect(within(summaryRegion).getByText('3')).toBeInTheDocument();
    expect(within(summaryRegion).getByText(/1 aberta/i)).toBeInTheDocument();
    expect(
      within(summaryRegion).getByText(/2 resolvidas/i),
    ).toBeInTheDocument();

    await user.click(
      await screen.findByRole('button', {
        name: /SAC-2026-0003/i,
      }),
    );

    expect(
      await screen.findByText(/celular na mesa durante o filme/i),
    ).toBeInTheDocument();

    // Complainant-only status buttons must NOT render for respondent
    expect(
      screen.queryByRole('button', { name: /^resolvida$/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /ainda precisa melhorar/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /^cancelar$/i }),
    ).not.toBeInTheDocument();

    // Request AI-assisted reply with chosen tone
    await user.click(
      screen.getByRole('button', {
        name: /pedido de desculpas \+ plano prático/i,
      }),
    );
    await user.click(
      screen.getByRole('button', { name: /resposta assistida por ia/i }),
    );

    const draftBtn = await screen.findByRole('button', {
      name: /peço desculpas sinceras/i,
    });
    await user.click(draftBtn);

    const replyBox = screen.getByLabelText(/sua resposta/i);
    expect(replyBox).toHaveValue(
      'Peço desculpas sinceras. No próximo filme o celular fica no modo não perturbe.',
    );

    await user.click(screen.getByRole('button', { name: /enviar mensagem/i }));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        `/api/sac/tickets/${improvementAgainstThiagoTicket.id}/ai-reply`,
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ tone: 'desculpas_pratico' }),
        }),
      );
      expect(fetchSpy).toHaveBeenCalledWith(
        `/api/sac/tickets/${improvementAgainstThiagoTicket.id}/messages`,
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            body: 'Peço desculpas sinceras. No próximo filme o celular fica no modo não perturbe.',
            aiAssisted: true,
          }),
        }),
      );
    });

    // Clearing a draft resets aiAssisted to false
    await user.click(draftBtn);
    await user.clear(replyBox);
    await user.type(replyBox, 'Obrigado por me lembrar com calma.');
    await user.click(screen.getByRole('button', { name: /enviar mensagem/i }));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        `/api/sac/tickets/${improvementAgainstThiagoTicket.id}/messages`,
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            body: 'Obrigado por me lembrar com calma.',
            aiAssisted: false,
          }),
        }),
      );
    });
  });

  it('in Meus Protocolos gates status buttons via shared helper, transitions to RESOLVIDA, uses inline cancel confirm, and hides AI reply for complainant', async () => {
    const respondedDetail = makeDetail(openedByThiagoRespondedTicket, {
      messages: [
        {
          id: 'msg-resp-1',
          ticketId: openedByThiagoRespondedTicket.id,
          senderId: nathalyUser.id,
          senderUsername: 'nathaly',
          senderDisplayName: 'Nathaly',
          body: 'Vou avisar com 15 minutos de antecedência da próxima vez!',
          aiAssisted: false,
          createdAt: '2026-12-28T00:10:00.000Z',
        },
      ],
    });
    const openDetail = makeDetail(openedByThiagoOpenTicket);

    const resolvedDetail = makeDetail(
      {
        ...openedByThiagoRespondedTicket,
        status: 'RESOLVIDA',
        updatedAt: '2026-12-28T16:00:00.000Z',
      },
      {
        messages: respondedDetail.messages,
        history: [
          ...respondedDetail.history,
          {
            id: 'hist-res-1',
            ticketId: openedByThiagoRespondedTicket.id,
            fromStatus: 'RESPONDIDA',
            toStatus: 'RESOLVIDA',
            changedByUserId: thiagoUser.id,
            changedByUsername: 'thiago',
            note: null,
            createdAt: '2026-12-28T16:00:00.000Z',
          },
        ],
      },
    );

    const cancelledDetail = makeDetail(
      {
        ...openedByThiagoOpenTicket,
        status: 'CANCELADA',
        updatedAt: '2026-12-28T16:05:00.000Z',
      },
      {
        history: [
          ...openDetail.history,
          {
            id: 'hist-can-1',
            ticketId: openedByThiagoOpenTicket.id,
            fromStatus: 'ABERTA',
            toStatus: 'CANCELADA',
            changedByUserId: thiagoUser.id,
            changedByUsername: 'thiago',
            note: null,
            createdAt: '2026-12-28T16:05:00.000Z',
          },
        ],
      },
    );

    const confirmSpy = vi.spyOn(window, 'confirm');

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const url = new URL(
          typeof input === 'string' ? input : input.toString(),
          'http://localhost',
        );
        const method = init?.method ?? 'GET';

        if (url.pathname === '/api/auth/me') {
          return jsonResponse({ user: thiagoUser });
        }
        if (url.pathname === '/api/sac/tickets' && method === 'GET') {
          return jsonResponse({
            tickets: [openedByThiagoRespondedTicket, openedByThiagoOpenTicket],
            improvementSummary: [],
          });
        }
        if (
          url.pathname ===
            `/api/sac/tickets/${openedByThiagoRespondedTicket.id}` &&
          method === 'GET'
        ) {
          return jsonResponse(respondedDetail);
        }
        if (
          url.pathname === `/api/sac/tickets/${openedByThiagoOpenTicket.id}` &&
          method === 'GET'
        ) {
          return jsonResponse(openDetail);
        }
        if (
          url.pathname ===
            `/api/sac/tickets/${openedByThiagoRespondedTicket.id}/status` &&
          method === 'PATCH'
        ) {
          return jsonResponse(resolvedDetail);
        }
        if (
          url.pathname ===
            `/api/sac/tickets/${openedByThiagoOpenTicket.id}/status` &&
          method === 'PATCH'
        ) {
          return jsonResponse(cancelledDetail);
        }
        return new Response(null, { status: 404 });
      });

    const user = userEvent.setup();
    renderSac('/app/hub/sac?tab=protocolos');

    // Open ABERTA ticket: only Cancelar allowed (never Resolvida / Ainda precisa melhorar)
    await user.click(
      await screen.findByRole('button', { name: /SAC-2026-0002/i }),
    );
    expect(
      await screen.findByText(/esqueceu de avisar que chegou em casa/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /resposta assistida por ia/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /^resolvida$/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /ainda precisa melhorar/i }),
    ).not.toBeInTheDocument();

    // Cancel uses inline confirmation (zero window.confirm)
    await user.click(screen.getByRole('button', { name: /^cancelar$/i }));
    await user.click(
      screen.getByRole('button', { name: /confirmar cancelamento/i }),
    );
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(fetchSpy).toHaveBeenCalledWith(
      `/api/sac/tickets/${openedByThiagoOpenTicket.id}/status`,
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ toStatus: 'CANCELADA' }),
      }),
    );

    // Go back and open RESPONDIDA ticket -> resolve it
    await user.click(
      screen.getByRole('button', { name: /voltar para a lista/i }),
    );
    await user.click(
      await screen.findByRole('button', { name: /SAC-2026-0001/i }),
    );
    expect(
      await screen.findByText(/atraso de 25 minutos para o jantar/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /resposta assistida por ia/i }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^resolvida$/i }));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        `/api/sac/tickets/${openedByThiagoRespondedTicket.id}/status`,
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ toStatus: 'RESOLVIDA' }),
        }),
      );
    });

    // Terminal state hides status buttons and composer
    expect(
      await screen.findByText(/protocolo encerrado/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /^resolvida$/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/sua resposta/i)).not.toBeInTheDocument();
  });

  it('suppresses empty state on initial fetch error with neutral alert and retry, and guards against stale tab responses', async () => {
    let attempts = 0;
    const deferredProtocolos: { resolve: ((res: Response) => void) | null } = {
      resolve: null,
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = new URL(
        typeof input === 'string' ? input : input.toString(),
        'http://localhost',
      );
      if (url.pathname === '/api/auth/me') {
        return jsonResponse({ user: thiagoUser });
      }
      if (url.pathname === '/api/sac/tickets') {
        const view = url.searchParams.get('view');
        if (view === 'mine_opened') {
          attempts += 1;
          if (attempts === 1) {
            return jsonResponse({ error: 'Falha ao carregar protocolos' }, 500);
          }
          if (attempts === 2) {
            return jsonResponse({
              tickets: [openedByThiagoRespondedTicket],
              improvementSummary: [],
            });
          }
          return new Promise<Response>((resolve) => {
            deferredProtocolos.resolve = resolve;
          });
        }
        if (view === 'my_improvements') {
          return jsonResponse({
            tickets: [improvementAgainstThiagoTicket],
            improvementSummary: improvementSummaryFixture,
          });
        }
      }
      return new Response(null, { status: 404 });
    });

    const user = userEvent.setup();
    renderSac('/app/hub/sac?tab=protocolos');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Falha ao carregar protocolos');
    expect(alert.className).not.toMatch(/pink/i);
    expect(
      screen.queryByText(/nenhum protocolo encontrado/i),
    ).not.toBeInTheDocument();

    // Retry succeeds
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText('SAC-2026-0001')).toBeInTheDocument();

    // Rapid switch: reload protocolos (slow) -> switch to melhorias (fast)
    await user.click(
      screen.getByRole('button', { name: /atualizar protocolos/i }),
    );
    await user.click(
      screen.getByRole('tab', { name: /pontos de melhoria/i }),
    );
    expect(await screen.findByText('SAC-2026-0003')).toBeInTheDocument();

    // Resolve stale response from protocolos after user is already on melhorias
    deferredProtocolos.resolve?.(
      jsonResponse({
        tickets: [openedByThiagoOpenTicket],
        improvementSummary: [],
      }),
    );

    await waitFor(() => {
      expect(screen.getByText('SAC-2026-0003')).toBeInTheDocument();
    });
    expect(screen.queryByText('SAC-2026-0002')).not.toBeInTheDocument();
  });

  it('handles Gemini 503 during triage with neutral alert and manual formal complaint fallback', async () => {
    const manualCreated = makeDetail({
      ...openedByThiagoOpenTicket,
      id: '55555555-5555-4555-8555-555555555555',
      protocolCode: 'SAC-2026-0009',
      category: 'combinados',
      severity: 'leve',
      summary: 'Louça ficou na pia após o jantar',
      details: 'Havia combinado que quem não cozinhava lavava.',
      expectedResolution: 'Cumprir o combinado antes de dormir.',
      incidentDate: null,
    });

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const url = new URL(
          typeof input === 'string' ? input : input.toString(),
          'http://localhost',
        );
        const method = init?.method ?? 'GET';

        if (url.pathname === '/api/auth/me') {
          return jsonResponse({ user: thiagoUser });
        }
        if (url.pathname === '/api/sac/triage' && method === 'POST') {
          return jsonResponse(
            { error: 'Gemini indisponível no momento' },
            503,
          );
        }
        if (url.pathname === '/api/sac/tickets' && method === 'POST') {
          return jsonResponse(manualCreated, 201);
        }
        if (url.pathname === '/api/sac/tickets' && method === 'GET') {
          return jsonResponse({
            tickets: [manualCreated.ticket],
            improvementSummary: [],
          });
        }
        return new Response(null, { status: 404 });
      });

    const user = userEvent.setup();
    renderSac();

    const chatInput = await screen.findByLabelText(/descreva o ocorrido/i);
    await user.type(chatInput, 'Quero abrir um protocolo sobre a louça.');
    await user.click(
      screen.getByRole('button', { name: /enviar para triagem/i }),
    );

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/gemini indisponível/i);
    expect(alert.className).not.toMatch(/pink/i);
    expect(chatInput).toHaveValue('Quero abrir um protocolo sobre a louça.');

    await user.click(
      screen.getByRole('button', {
        name: /preencher formulário formal manualmente/i,
      }),
    );

    await user.selectOptions(
      screen.getByLabelText(/^categoria$/i),
      'combinados',
    );
    await user.selectOptions(screen.getByLabelText(/^gravidade$/i), 'leve');
    await user.type(
      screen.getByLabelText(/^resumo$/i),
      'Louça ficou na pia após o jantar',
    );
    const detailsInput = screen.getByLabelText(/^detalhes do ocorrido$/i);
    expect(detailsInput).toHaveValue(
      'Quero abrir um protocolo sobre a louça.',
    );
    await user.clear(detailsInput);
    await user.type(
      detailsInput,
      'Havia combinado que quem não cozinhava lavava.',
    );
    await user.type(
      screen.getByLabelText(/^resolução esperada$/i),
      'Cumprir o combinado antes de dormir.',
    );
    await user.click(
      screen.getByRole('button', { name: /confirmar e protocolar/i }),
    );

    expect(await screen.findByText('SAC-2026-0009')).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/sac/tickets',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          category: 'combinados',
          severity: 'leve',
          summary: 'Louça ficou na pia após o jantar',
          details: 'Havia combinado que quem não cozinhava lavava.',
          expectedResolution: 'Cumprir o combinado antes de dormir.',
          incidentDate: null,
          rawTranscript: [],
        }),
      }),
    );
  });

  it('handles Gemini 503 on AI reply drafts with neutral alert while keeping manual composer usable', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = new URL(
        typeof input === 'string' ? input : input.toString(),
        'http://localhost',
      );
      const method = init?.method ?? 'GET';

      if (url.pathname === '/api/auth/me') {
        return jsonResponse({ user: thiagoUser });
      }
      if (url.pathname === '/api/sac/tickets' && method === 'GET') {
        return jsonResponse({
          tickets: [improvementAgainstThiagoTicket],
          improvementSummary: improvementSummaryFixture,
        });
      }
      if (
        url.pathname ===
          `/api/sac/tickets/${improvementAgainstThiagoTicket.id}` &&
        method === 'GET'
      ) {
        return jsonResponse(makeDetail(improvementAgainstThiagoTicket));
      }
      if (
        url.pathname ===
          `/api/sac/tickets/${improvementAgainstThiagoTicket.id}/ai-reply` &&
        method === 'POST'
      ) {
        return jsonResponse({ error: 'Gemini offline' }, 503);
      }
      return new Response(null, { status: 404 });
    });

    const user = userEvent.setup();
    renderSac('/app/hub/sac?tab=melhorias');

    await user.click(
      await screen.findByRole('button', { name: /SAC-2026-0003/i }),
    );
    await user.click(
      await screen.findByRole('button', { name: /resposta assistida por ia/i }),
    );

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/gemini offline/i);
    expect(alert.className).not.toMatch(/pink/i);
    expect(screen.getByLabelText(/sua resposta/i)).toBeEnabled();
  });

  it('discards late triage resolution and rejection after clicking Reiniciar atendimento', async () => {
    let triageCall = 0;
    const firstTriage: { resolve: ((res: Response) => void) | null } = {
      resolve: null,
    };
    const secondTriage: { reject: ((err: unknown) => void) | null } = {
      reject: null,
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = new URL(
        typeof input === 'string' ? input : input.toString(),
        'http://localhost',
      );
      const method = init?.method ?? 'GET';

      if (url.pathname === '/api/auth/me') {
        return jsonResponse({ user: thiagoUser });
      }
      if (url.pathname === '/api/sac/triage' && method === 'POST') {
        triageCall += 1;
        if (triageCall === 1) {
          return new Promise<Response>((resolve) => {
            firstTriage.resolve = resolve;
          });
        }
        return new Promise<Response>((_, reject) => {
          secondTriage.reject = reject;
        });
      }
      return new Response(null, { status: 404 });
    });

    const user = userEvent.setup();
    renderSac();

    const chatInput = await screen.findByLabelText(/descreva o ocorrido/i);
    await user.type(chatInput, 'Primeira conversa que será descartada.');
    await user.click(
      screen.getByRole('button', { name: /enviar para triagem/i }),
    );
    expect(
      screen.getByRole('button', { name: /analisando/i }),
    ).toBeDisabled();

    await user.click(
      screen.getByRole('button', { name: /reiniciar atendimento/i }),
    );
    expect(
      screen.getByRole('button', { name: /enviar para triagem/i }),
    ).toBeEnabled();
    expect(chatInput).toHaveValue('');

    // Late resolution from discarded first conversation must be ignored
    await act(async () => {
      firstTriage.resolve?.(
        jsonResponse({
          reply: 'Resposta obsoleta que não deve aparecer.',
          readyToConfirm: true,
          missingFields: [],
          draft: {
            category: 'pontualidade',
            severity: 'grave',
            summary: 'Rascunho descartado',
            details: 'Detalhes descartados',
            expectedResolution: 'Resolução descartada',
            incidentDate: '2026-12-27',
          },
        } satisfies SacTriageResponseDto),
      );
      await Promise.resolve();
    });

    expect(
      screen.queryByText(/resposta obsoleta que não deve aparecer/i),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: /cartão de confirmação formal/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/primeira conversa que será descartada/i),
    ).not.toBeInTheDocument();

    // Start second triage turn, reset, then late rejection must not show alert or restore text
    await user.type(chatInput, 'Segunda conversa descartada.');
    await user.click(
      screen.getByRole('button', { name: /enviar para triagem/i }),
    );
    await user.click(
      screen.getByRole('button', { name: /reiniciar atendimento/i }),
    );

    await act(async () => {
      secondTriage.reject?.(new Error('Falha tardia da IA'));
      await Promise.resolve();
    });

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(chatInput).toHaveValue('');
    expect(
      screen.queryByText(/segunda conversa descartada/i),
    ).not.toBeInTheDocument();
  });

  it('ignores late PATCH status and POST message completions after switching tickets or tabs', async () => {
    const deferredStatus: { resolve: ((res: Response) => void) | null } = {
      resolve: null,
    };
    const deferredMessage: { resolve: ((res: Response) => void) | null } = {
      resolve: null,
    };

    const respondedDetail = makeDetail(openedByThiagoRespondedTicket);
    const openDetail = makeDetail(openedByThiagoOpenTicket);
    const resolvedTicketA: SacTicketDto = {
      ...openedByThiagoRespondedTicket,
      status: 'RESOLVIDA',
      updatedAt: '2026-12-28T17:00:00.000Z',
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = new URL(
        typeof input === 'string' ? input : input.toString(),
        'http://localhost',
      );
      const method = init?.method ?? 'GET';

      if (url.pathname === '/api/auth/me') {
        return jsonResponse({ user: thiagoUser });
      }
      if (url.pathname === '/api/sac/tickets' && method === 'GET') {
        const view = url.searchParams.get('view');
        if (view === 'mine_opened') {
          return jsonResponse({
            tickets: [openedByThiagoRespondedTicket, openedByThiagoOpenTicket],
            improvementSummary: [],
          });
        }
        if (view === 'my_improvements') {
          return jsonResponse({
            tickets: [improvementAgainstThiagoTicket],
            improvementSummary: improvementSummaryFixture,
          });
        }
      }
      if (
        url.pathname ===
          `/api/sac/tickets/${openedByThiagoRespondedTicket.id}` &&
        method === 'GET'
      ) {
        return jsonResponse(respondedDetail);
      }
      if (
        url.pathname === `/api/sac/tickets/${openedByThiagoOpenTicket.id}` &&
        method === 'GET'
      ) {
        return jsonResponse(openDetail);
      }
      if (
        url.pathname ===
          `/api/sac/tickets/${openedByThiagoRespondedTicket.id}/status` &&
        method === 'PATCH'
      ) {
        return new Promise<Response>((resolve) => {
          deferredStatus.resolve = resolve;
        });
      }
      if (
        url.pathname ===
          `/api/sac/tickets/${openedByThiagoOpenTicket.id}/messages` &&
        method === 'POST'
      ) {
        return new Promise<Response>((resolve) => {
          deferredMessage.resolve = resolve;
        });
      }
      return new Response(null, { status: 404 });
    });

    const user = userEvent.setup();
    renderSac('/app/hub/sac?tab=protocolos');

    // Open Ticket A, trigger pending PATCH status, go back, open Ticket B
    await user.click(
      await screen.findByRole('button', { name: /SAC-2026-0001/i }),
    );
    await user.click(
      await screen.findByRole('button', { name: /^resolvida$/i }),
    );
    await user.click(
      screen.getByRole('button', { name: /voltar para a lista/i }),
    );
    await user.click(
      await screen.findByRole('button', { name: /SAC-2026-0002/i }),
    );
    expect(
      await screen.findByText(/esqueceu de avisar que chegou em casa/i),
    ).toBeInTheDocument();

    // Late PATCH completion for Ticket A must NOT overwrite Ticket B detail
    await act(async () => {
      deferredStatus.resolve?.(jsonResponse(makeDetail(resolvedTicketA)));
      await Promise.resolve();
    });

    expect(
      screen.getByText(/esqueceu de avisar que chegou em casa/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/atraso de 25 minutos para o jantar/i),
    ).not.toBeInTheDocument();

    // On Ticket B, trigger pending POST message, then switch tab to Pontos de Melhoria
    await user.type(
      screen.getByLabelText(/sua resposta/i),
      'Complemento pendente',
    );
    await user.click(screen.getByRole('button', { name: /enviar mensagem/i }));
    await user.click(
      screen.getByRole('tab', { name: /pontos de melhoria/i }),
    );

    const summaryRegion = await screen.findByRole('region', {
      name: /resumo por categoria/i,
    });
    expect(
      within(summaryRegion).getByText('Atenção e carinho'),
    ).toBeInTheDocument();
    expect(await screen.findByText('SAC-2026-0003')).toBeInTheDocument();

    // Late POST message completion from protocolos must NOT overwrite melhorias list/summary
    await act(async () => {
      deferredMessage.resolve?.(
        jsonResponse(
          {
            message: {
              id: 'msg-late-1',
              ticketId: openedByThiagoOpenTicket.id,
              senderId: thiagoUser.id,
              senderUsername: 'thiago',
              senderDisplayName: 'Thiago',
              body: 'Complemento pendente',
              aiAssisted: false,
              createdAt: '2026-12-28T17:10:00.000Z',
            },
            ticket: openedByThiagoOpenTicket,
          },
          201,
        ),
      );
      await Promise.resolve();
    });

    expect(screen.getByText('SAC-2026-0003')).toBeInTheDocument();
    expect(screen.queryByText('SAC-2026-0002')).not.toBeInTheDocument();
    expect(
      within(
        screen.getByRole('region', { name: /resumo por categoria/i }),
      ).getByText('Atenção e carinho'),
    ).toBeInTheDocument();
  });
});
