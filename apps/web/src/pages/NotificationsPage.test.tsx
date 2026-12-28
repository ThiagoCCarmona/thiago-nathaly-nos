import type { NotificationLogDto, QuickNotificationDto } from '@nos/shared';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../context/AuthContext';
import { RealtimeProvider } from '../context/RealtimeContext';
import { NotificationsPage } from './NotificationsPage';

const thiagoUser = {
  id: 'u-thiago',
  username: 'thiago' as const,
  displayName: 'Thiago',
};

const initialPresets: QuickNotificationDto[] = [
  {
    id: '00000000-0000-4000-b000-000000000001',
    title: 'Tô com saudade',
    body: 'Passando para lembrar que estou com saudade de você.',
    icon: 'heart',
    sortOrder: 0,
  },
];

const initialHistory: NotificationLogDto[] = [
  {
    id: 'n-1',
    senderId: 'u-nathaly',
    senderUsername: 'nathaly',
    senderDisplayName: 'Nathaly',
    recipientId: 'u-thiago',
    recipientUsername: 'thiago',
    recipientDisplayName: 'Thiago',
    title: 'Te amo',
    body: 'Só queria te dizer que te amo muito.',
    category: 'quick_preset',
    deepLink: '/app/hub/notificacoes',
    createdAt: '2026-12-28T15:00:00.000Z',
  },
];

class MockWebSocket {
  static OPEN = 1;
  static instances: MockWebSocket[] = [];

  url: string;
  readyState = 1;
  onopen: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onclose: ((ev: CloseEvent) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  send(_data: string) {}

  close() {
    this.readyState = 3;
  }

  emitMessage(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) } as MessageEvent);
  }
}

function renderNotificationsPage() {
  return render(
    <MemoryRouter initialEntries={['/app/hub/notificacoes']}>
      <AuthProvider>
        <RealtimeProvider>
          <NotificationsPage />
        </RealtimeProvider>
      </AuthProvider>
    </MemoryRouter>,
  );
}

function mockStandardFetch(options?: { vapidPublicKey?: string | null }) {
  const presets = [...initialPresets];
  const history = [...initialHistory];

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
      if (url === '/api/push/vapid-public-key' && method === 'GET') {
        return new Response(
          JSON.stringify({
            publicKey:
              options && 'vapidPublicKey' in options
                ? options.vapidPublicKey
                : 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/notifications/presets' && method === 'GET') {
        return new Response(JSON.stringify({ presets }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/notifications/presets' && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          title: string;
          body: string;
          icon: QuickNotificationDto['icon'];
          sortOrder?: number;
        };
        const created: QuickNotificationDto = {
          id: '00000000-0000-4000-b000-000000000099',
          title: body.title,
          body: body.body,
          icon: body.icon,
          sortOrder: body.sortOrder ?? presets.length,
        };
        presets.push(created);
        return new Response(JSON.stringify(created), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (
        url ===
          '/api/notifications/presets/00000000-0000-4000-b000-000000000001/send' &&
        method === 'POST'
      ) {
        const log: NotificationLogDto = {
          id: 'n-preset-sent',
          senderId: 'u-thiago',
          senderUsername: 'thiago',
          senderDisplayName: 'Thiago',
          recipientId: 'u-nathaly',
          recipientUsername: 'nathaly',
          recipientDisplayName: 'Nathaly',
          title: 'Tô com saudade',
          body: 'Passando para lembrar que estou com saudade de você.',
          category: 'quick_preset',
          deepLink: '/app/hub/notificacoes',
          createdAt: '2026-12-28T18:00:00.000Z',
        };
        history.unshift(log);
        return new Response(JSON.stringify(log), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (
        url ===
          '/api/notifications/presets/00000000-0000-4000-b000-000000000001' &&
        method === 'DELETE'
      ) {
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/notifications/custom' && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          title: string;
          body: string;
        };
        const log: NotificationLogDto = {
          id: 'n-custom-sent',
          senderId: 'u-thiago',
          senderUsername: 'thiago',
          senderDisplayName: 'Thiago',
          recipientId: 'u-nathaly',
          recipientUsername: 'nathaly',
          recipientDisplayName: 'Nathaly',
          title: body.title,
          body: body.body,
          category: 'custom',
          deepLink: '/app/hub/notificacoes',
          createdAt: '2026-12-28T18:10:00.000Z',
        };
        history.unshift(log);
        return new Response(JSON.stringify(log), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.startsWith('/api/notifications/history') && method === 'GET') {
        return new Response(JSON.stringify({ history }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      return new Response(null, { status: 404 });
    });
}

const originalUserAgentDescriptor = Object.getOwnPropertyDescriptor(
  navigator,
  'userAgent',
);
const originalStandaloneDescriptor = Object.getOwnPropertyDescriptor(
  navigator,
  'standalone',
);
const originalPushManagerDescriptor = Object.getOwnPropertyDescriptor(
  window,
  'PushManager',
);
const originalNotificationDescriptor = Object.getOwnPropertyDescriptor(
  window,
  'Notification',
);
const originalServiceWorkerDescriptor = Object.getOwnPropertyDescriptor(
  navigator,
  'serviceWorker',
);
const originalWebSocket = globalThis.WebSocket;

afterEach(() => {
  vi.restoreAllMocks();
  MockWebSocket.instances = [];
  globalThis.WebSocket = originalWebSocket;

  if (originalUserAgentDescriptor) {
    Object.defineProperty(navigator, 'userAgent', originalUserAgentDescriptor);
  } else {
    Reflect.deleteProperty(navigator, 'userAgent');
  }
  if (originalServiceWorkerDescriptor) {
    Object.defineProperty(
      navigator,
      'serviceWorker',
      originalServiceWorkerDescriptor,
    );
  } else {
    Reflect.deleteProperty(navigator, 'serviceWorker');
  }
  if (originalStandaloneDescriptor) {
    Object.defineProperty(
      navigator,
      'standalone',
      originalStandaloneDescriptor,
    );
  } else {
    Reflect.deleteProperty(navigator, 'standalone');
  }
  if (originalPushManagerDescriptor) {
    Object.defineProperty(window, 'PushManager', originalPushManagerDescriptor);
  } else {
    Reflect.deleteProperty(window, 'PushManager');
  }
  if (originalNotificationDescriptor) {
    Object.defineProperty(
      window,
      'Notification',
      originalNotificationDescriptor,
    );
  } else {
    Reflect.deleteProperty(window, 'Notification');
  }
});

describe('NotificationsPage', () => {
  it('renders tailored iOS Home Screen install guidance without crashing when PushManager is missing on iOS Safari', async () => {
    Object.defineProperty(navigator, 'userAgent', {
      configurable: true,
      value:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1',
    });
    Object.defineProperty(navigator, 'standalone', {
      configurable: true,
      value: false,
    });
    Reflect.deleteProperty(window, 'PushManager');
    Reflect.deleteProperty(window, 'Notification');

    mockStandardFetch();
    renderNotificationsPage();

    const deviceSection = await screen.findByRole('region', {
      name: /push neste aparelho/i,
    });
    expect(
      within(deviceSection).getByText(/iPhone 17 Pro/i),
    ).toBeInTheDocument();
    expect(within(deviceSection).getByText(/Compartilhar/i)).toBeInTheDocument();
    expect(
      within(deviceSection).getByText(/Adicionar à Tela de Início/i),
    ).toBeInTheDocument();
    expect(
      within(deviceSection).getByText(/Ativar notificações/i),
    ).toBeInTheDocument();
    expect(await screen.findByText('Tô com saudade')).toBeInTheDocument();
  });

  it('lists presets and history, sends a preset, creates a new preset, deletes with inline confirmation, and sends a custom push', async () => {
    const fetchSpy = mockStandardFetch();
    const confirmSpy = vi.spyOn(window, 'confirm');
    const user = userEvent.setup();

    renderNotificationsPage();

    const presetsSection = await screen.findByRole('region', {
      name: /atalhos rápidos/i,
    });
    const historySection = screen.getByRole('region', {
      name: /histórico recente/i,
    });

    expect(
      await within(presetsSection).findByText('Tô com saudade'),
    ).toBeInTheDocument();
    expect(await within(historySection).findByText('Te amo')).toBeInTheDocument();
    expect(within(historySection).getByText('Toque rápido')).toBeInTheDocument();

    // Send preset
    await user.click(
      within(presetsSection).getByRole('button', {
        name: /enviar atalho tô com saudade/i,
      }),
    );
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/notifications/presets/00000000-0000-4000-b000-000000000001/send',
        expect.objectContaining({ method: 'POST', credentials: 'include' }),
      );
    });
    expect(await screen.findByRole('status')).toHaveTextContent(
      /Tô com saudade/i,
    );

    // Create new preset
    await user.click(
      within(presetsSection).getByRole('button', { name: /novo atalho/i }),
    );
    await user.type(
      within(presetsSection).getByLabelText(/título do atalho/i),
      'Café pronto',
    );
    await user.type(
      within(presetsSection).getByLabelText(/mensagem do atalho/i),
      'Passei café fresquinho agora.',
    );
    await user.click(
      within(presetsSection).getByRole('button', { name: /^café$/i }),
    );
    await user.click(
      within(presetsSection).getByRole('button', { name: /criar atalho/i }),
    );

    expect(
      await within(presetsSection).findByText('Café pronto'),
    ).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/notifications/presets',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          title: 'Café pronto',
          body: 'Passei café fresquinho agora.',
          icon: 'coffee',
          sortOrder: 1,
        }),
      }),
    );

    // Inline delete confirmation (no window.confirm)
    await user.click(
      within(presetsSection).getByRole('button', {
        name: /excluir atalho tô com saudade/i,
      }),
    );
    await user.click(
      within(presetsSection).getByRole('button', {
        name: /confirmar exclusão/i,
      }),
    );
    await waitFor(() => {
      expect(
        within(presetsSection).queryByText('Tô com saudade'),
      ).not.toBeInTheDocument();
    });
    expect(confirmSpy).not.toHaveBeenCalled();

    // Send custom push
    const customSection = screen.getByRole('region', {
      name: /mensagem personalizada/i,
    });
    await user.type(
      within(customSection).getByLabelText(/título/i),
      'Cheguei bem',
    );
    await user.type(
      within(customSection).getByLabelText(/mensagem/i),
      'Acabei de estacionar em casa.',
    );
    await user.click(
      within(customSection).getByRole('button', { name: /enviar agora/i }),
    );

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/notifications/custom',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            title: 'Cheguei bem',
            body: 'Acabei de estacionar em casa.',
          }),
        }),
      );
    });
    expect(
      await within(historySection).findByText('Cheguei bem'),
    ).toBeInTheDocument();
    expect(
      within(historySection).getByText('Mensagem livre'),
    ).toBeInTheDocument();
  });

  it('suppresses empty states on initial load error and offers retry', async () => {
    let attempts = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/auth/me') {
        return new Response(JSON.stringify({ user: thiagoUser }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/push/vapid-public-key') {
        return new Response(JSON.stringify({ publicKey: null }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/notifications/presets') {
        attempts += 1;
        if (attempts === 1) {
          return new Response(
            JSON.stringify({ error: 'Falha ao carregar notificações' }),
            {
              status: 500,
              headers: { 'Content-Type': 'application/json' },
            },
          );
        }
        return new Response(JSON.stringify({ presets: initialPresets }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.startsWith('/api/notifications/history')) {
        return new Response(JSON.stringify({ history: initialHistory }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(null, { status: 404 });
    });

    const user = userEvent.setup();
    renderNotificationsPage();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Falha ao carregar notificações');
    expect(alert.className).not.toMatch(/pink/i);
    expect(
      screen.queryByText(/nenhum atalho cadastrado/i),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/nenhuma notificação enviada ainda/i),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText('Tô com saudade')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('appends live notification_received WebSocket events into history and handles missing VAPID key gracefully', async () => {
    globalThis.WebSocket = MockWebSocket as unknown as typeof WebSocket;
    Object.defineProperty(window, 'PushManager', {
      configurable: true,
      value: class PushManager {},
    });
    Object.defineProperty(window, 'Notification', {
      configurable: true,
      value: { permission: 'default', requestPermission: vi.fn() },
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        getRegistration: vi.fn().mockResolvedValue(undefined),
      },
    });

    mockStandardFetch({ vapidPublicKey: null });
    renderNotificationsPage();

    expect(
      await screen.findByText(/chaves VAPID ainda não configuradas/i),
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(MockWebSocket.instances.length).toBe(1);
    });

    act(() => {
      MockWebSocket.instances[0]?.emitMessage({
        type: 'notification_received',
        notification: {
          id: 'n-live-1',
          senderId: 'u-nathaly',
          senderUsername: 'nathaly',
          senderDisplayName: 'Nathaly',
          recipientId: 'u-thiago',
          recipientUsername: 'thiago',
          recipientDisplayName: 'Thiago',
          title: 'Cheguei no trabalho',
          body: 'Tudo certo por aqui!',
          category: 'geofence_enter',
          deepLink: '/app/mapa',
          createdAt: '2026-12-28T19:00:00.000Z',
        },
      });
    });

    const historySection = screen.getByRole('region', {
      name: /histórico recente/i,
    });
    expect(
      await within(historySection).findByText('Cheguei no trabalho'),
    ).toBeInTheDocument();
    expect(within(historySection).getByText('Chegada')).toBeInTheDocument();
  });

  it('transitions device card to denied guidance immediately when permission is denied at runtime', async () => {
    const notificationMock = {
      permission: 'default' as NotificationPermission,
      requestPermission: vi.fn(async () => {
        notificationMock.permission = 'denied';
        return 'denied' as NotificationPermission;
      }),
    };
    Object.defineProperty(window, 'PushManager', {
      configurable: true,
      value: class PushManager {},
    });
    Object.defineProperty(window, 'Notification', {
      configurable: true,
      value: notificationMock,
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        getRegistration: vi.fn().mockResolvedValue(undefined),
      },
    });

    mockStandardFetch();
    const user = userEvent.setup();
    renderNotificationsPage();

    const activateBtn = await screen.findByRole('button', {
      name: /ativar notificações/i,
    });
    await user.click(activateBtn);

    expect(
      await screen.findByText(/notificações estão bloqueadas para este site/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /ativar notificações/i }),
    ).not.toBeInTheDocument();
  });
});
