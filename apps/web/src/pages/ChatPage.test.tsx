import type {
  ChatMediaItemDto,
  ChatMessageDto,
  PartnerAvatarProfile,
} from '@nos/shared';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../context/AuthContext';
import { RealtimeProvider } from '../context/RealtimeContext';
import { ChatPage } from './ChatPage';

const thiagoUser = {
  id: 'u-thiago',
  username: 'thiago' as const,
  displayName: 'Thiago',
};

const nathalySender = {
  id: 'u-nathaly',
  username: 'nathaly' as const,
  displayName: 'Nathaly',
};

const thiagoSender = {
  id: 'u-thiago',
  username: 'thiago' as const,
  displayName: 'Thiago',
};

const avatarProfiles: PartnerAvatarProfile[] = [
  {
    username: 'thiago',
    displayName: 'Thiago',
    avatarMediaId: 'media-avatar-t',
    avatarUrl: '/api/media/media-avatar-t',
    activeFrame: null,
  },
  {
    username: 'nathaly',
    displayName: 'Nathaly',
    avatarMediaId: 'media-avatar-n',
    avatarUrl: '/api/media/media-avatar-n',
    activeFrame: {
      id: '00000000-0000-4000-a000-000000000001',
      name: 'Neon Rosa',
      isPreset: true,
      config: {
        borderStyle: 'glow',
        primaryColor: '#FF4D94',
        secondaryColor: '#FF85B8',
        thickness: 3,
        glowIntensity: 12,
      },
      overlayMediaId: null,
      overlayUrl: null,
      createdAt: '2026-12-28T10:00:00.000Z',
    },
  },
];

const initialMessages: ChatMessageDto[] = [
  {
    id: 'msg-1',
    sender: nathalySender,
    body: 'Oi amor, como foi o dia?',
    media: [],
    readAt: null,
    createdAt: '2026-12-28T18:00:00.000Z',
  },
  {
    id: 'msg-2',
    sender: thiagoSender,
    body: 'Foi ótimo! Olha essa foto.',
    media: [
      {
        id: 'media-chat-1',
        url: '/api/media/media-chat-1',
        width: 800,
        height: 600,
      },
    ],
    readAt: null,
    createdAt: '2026-12-28T18:05:00.000Z',
  },
];

const sharedMediaItems: ChatMediaItemDto[] = [
  {
    id: 'media-chat-1',
    messageId: 'msg-2',
    url: '/api/media/media-chat-1',
    width: 800,
    height: 600,
    sender: thiagoSender,
    createdAt: '2026-12-28T18:05:00.000Z',
  },
  {
    id: 'media-chat-2',
    messageId: 'msg-0',
    url: '/api/media/media-chat-2',
    width: 600,
    height: 800,
    sender: nathalySender,
    createdAt: '2026-12-27T21:30:00.000Z',
  },
];

class MockWebSocket {
  static OPEN = 1;
  static instances: MockWebSocket[] = [];

  url: string;
  readyState = 1;
  sent: unknown[] = [];
  onopen: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onclose: ((ev: CloseEvent) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  send(data: string) {
    this.sent.push(JSON.parse(data));
  }

  close() {
    this.readyState = 3;
  }

  triggerOpen() {
    this.readyState = 1;
    this.onopen?.(new Event('open'));
  }

  emitMessage(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) } as MessageEvent);
  }
}

const originalWebSocket = globalThis.WebSocket;
const originalVisibilityStateDescriptor = Object.getOwnPropertyDescriptor(
  document,
  'visibilityState',
);

function setVisibilityState(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    value: state,
  });
}

function renderChatPage(showChat = true) {
  return render(
    <MemoryRouter initialEntries={['/app/chat']}>
      <AuthProvider>
        <RealtimeProvider>
          {showChat ? <ChatPage /> : <div>Outra rota</div>}
        </RealtimeProvider>
      </AuthProvider>
    </MemoryRouter>,
  );
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  MockWebSocket.instances = [];
  globalThis.WebSocket = originalWebSocket;

  if (originalVisibilityStateDescriptor) {
    Object.defineProperty(
      document,
      'visibilityState',
      originalVisibilityStateDescriptor,
    );
  } else {
    Reflect.deleteProperty(document, 'visibilityState');
  }
});

describe('ChatPage', () => {
  it('loads messages and partner framed avatar, marks partner messages read, and manages chat_focus lifecycle', async () => {
    globalThis.WebSocket = MockWebSocket as unknown as typeof WebSocket;
    setVisibilityState('visible');

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const url = typeof input === 'string' ? input : input.toString();
        const method = init?.method ?? 'GET';

        if (url === '/api/auth/me') {
          return jsonResponse({ user: thiagoUser });
        }
        if (url === '/api/avatars/profiles') {
          return jsonResponse({ profiles: avatarProfiles });
        }
        if (url.startsWith('/api/chat/messages') && method === 'GET') {
          return jsonResponse({ messages: initialMessages, nextCursor: null });
        }
        if (url === '/api/chat/read' && method === 'POST') {
          return jsonResponse({
            readAt: '2026-12-28T18:10:00.000Z',
            updatedCount: 1,
          });
        }
        return new Response(null, { status: 404 });
      });

    const { rerender } = renderChatPage(true);

    expect(
      await screen.findByText('Oi amor, como foi o dia?'),
    ).toBeInTheDocument();
    expect(screen.getByText('Foi ótimo! Olha essa foto.')).toBeInTheDocument();

    const partnerAvatar = await screen.findByRole('img', {
      name: /Avatar de Nathaly/i,
    });
    expect(partnerAvatar).toHaveAttribute('src', '/api/media/media-avatar-n');
    expect(
      partnerAvatar.closest('[data-frame-style="glow"]'),
    ).not.toBeNull();

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/chat/read',
        expect.objectContaining({ method: 'POST', credentials: 'include' }),
      );
    });

    await waitFor(() => {
      expect(MockWebSocket.instances).toHaveLength(1);
    });
    const socket = MockWebSocket.instances[0]!;

    // Simulate socket open (connect/reconnect)
    act(() => {
      socket.triggerOpen();
    });

    expect(socket.sent).toContainEqual({ type: 'chat_focus', focused: true });

    // Simulate tab going hidden -> focused: false, then visible -> focused: true
    act(() => {
      setVisibilityState('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(socket.sent).toContainEqual({ type: 'chat_focus', focused: false });

    const sentCountBeforeVisible = socket.sent.length;
    act(() => {
      setVisibilityState('visible');
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(socket.sent.slice(sentCountBeforeVisible)).toContainEqual({
      type: 'chat_focus',
      focused: true,
    });

    // Leaving /app/chat unmounts ChatPage while RealtimeProvider stays mounted
    const sentCountBeforeUnmount = socket.sent.length;
    rerender(
      <MemoryRouter initialEntries={['/app/nos']}>
        <AuthProvider>
          <RealtimeProvider>
            <div>Outra rota</div>
          </RealtimeProvider>
        </AuthProvider>
      </MemoryRouter>,
    );
    expect(socket.sent.slice(sentCountBeforeUnmount)).toContainEqual({
      type: 'chat_focus',
      focused: false,
    });
  });

  it('sends text messages and deduplicates live incoming chat_message events, updates read receipts, and handles partner typing', async () => {
    globalThis.WebSocket = MockWebSocket as unknown as typeof WebSocket;
    setVisibilityState('visible');

    let readCalls = 0;
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const url = typeof input === 'string' ? input : input.toString();
        const method = init?.method ?? 'GET';

        if (url === '/api/auth/me') {
          return jsonResponse({ user: thiagoUser });
        }
        if (url === '/api/avatars/profiles') {
          return jsonResponse({ profiles: avatarProfiles });
        }
        if (url.startsWith('/api/chat/messages') && method === 'GET') {
          return jsonResponse({ messages: initialMessages, nextCursor: null });
        }
        if (url === '/api/chat/read' && method === 'POST') {
          readCalls += 1;
          return jsonResponse({
            readAt: '2026-12-28T18:15:00.000Z',
            updatedCount: 1,
          });
        }
        if (url === '/api/chat/messages' && method === 'POST') {
          const payload = JSON.parse(String(init?.body ?? '{}')) as {
            body: string;
            mediaIds: string[];
          };
          const created: ChatMessageDto = {
            id: 'msg-3',
            sender: thiagoSender,
            body: payload.body,
            media: [],
            readAt: null,
            createdAt: '2026-12-28T18:12:00.000Z',
          };
          return jsonResponse(created, 201);
        }
        return new Response(null, { status: 404 });
      });

    const user = userEvent.setup();
    renderChatPage();

    expect(
      await screen.findByText('Oi amor, como foi o dia?'),
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(MockWebSocket.instances).toHaveLength(1);
    });
    const socket = MockWebSocket.instances[0]!;
    act(() => {
      socket.triggerOpen();
    });

    const input = screen.getByRole('textbox', { name: /^mensagem$/i });
    await user.type(input, 'Chegando em casa!');
    expect(socket.sent).toContainEqual({ type: 'typing', isTyping: true });

    await user.click(screen.getByRole('button', { name: /enviar mensagem/i }));

    expect(await screen.findByText('Chegando em casa!')).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/chat/messages',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ body: 'Chegando em casa!', mediaIds: [] }),
      }),
    );

    // Duplicate WS echo of our own just-sent message must NOT render twice
    act(() => {
      socket.emitMessage({
        type: 'chat_message',
        message: {
          id: 'msg-3',
          sender: thiagoSender,
          body: 'Chegando em casa!',
          media: [],
          readAt: null,
          createdAt: '2026-12-28T18:12:00.000Z',
        },
      });
    });
    expect(screen.getAllByText('Chegando em casa!')).toHaveLength(1);

    // Incoming partner typing indicator
    act(() => {
      socket.emitMessage({
        type: 'chat_typing',
        username: 'nathaly',
        isTyping: true,
      });
    });
    expect(await screen.findByText(/digitando\.\.\./i)).toBeInTheDocument();

    // Incoming partner message appends once, clears typing, and triggers POST /api/chat/read
    const readCallsBefore = readCalls;
    act(() => {
      socket.emitMessage({
        type: 'chat_message',
        message: {
          id: 'msg-4',
          sender: nathalySender,
          body: 'Te esperando aqui!',
          media: [],
          readAt: null,
          createdAt: '2026-12-28T18:13:00.000Z',
        },
      });
    });
    expect(await screen.findByText('Te esperando aqui!')).toBeInTheDocument();
    expect(screen.queryByText(/digitando\.\.\./i)).not.toBeInTheDocument();
    await waitFor(() => {
      expect(readCalls).toBeGreaterThan(readCallsBefore);
    });

    // Read receipt updates own messages from Enviada -> Lida
    expect(screen.getAllByText('Enviada').length).toBeGreaterThan(0);
    act(() => {
      socket.emitMessage({
        type: 'chat_read',
        readerUsername: 'nathaly',
        readAt: '2026-12-28T18:14:00.000Z',
      });
    });
    await waitFor(() => {
      expect(screen.queryByText('Enviada')).not.toBeInTheDocument();
    });
    expect(screen.getAllByText('Lida').length).toBeGreaterThanOrEqual(2);
  });

  it('auto-clears partner typing indicator after ~4s timeout', async () => {
    globalThis.WebSocket = MockWebSocket as unknown as typeof WebSocket;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/auth/me') {
        return jsonResponse({ user: thiagoUser });
      }
      if (url === '/api/avatars/profiles') {
        return jsonResponse({ profiles: avatarProfiles });
      }
      if (url.startsWith('/api/chat/messages')) {
        return jsonResponse({ messages: initialMessages, nextCursor: null });
      }
      if (url === '/api/chat/read') {
        return jsonResponse({
          readAt: '2026-12-28T18:10:00.000Z',
          updatedCount: 1,
        });
      }
      return new Response(null, { status: 404 });
    });

    renderChatPage();
    expect(
      await screen.findByText('Oi amor, como foi o dia?'),
    ).toBeInTheDocument();

    const socket = MockWebSocket.instances[0]!;
    vi.useFakeTimers();

    act(() => {
      socket.emitMessage({
        type: 'chat_typing',
        username: 'nathaly',
        isTyping: true,
      });
    });
    expect(screen.getByText(/digitando\.\.\./i)).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(4_100);
    });
    expect(screen.queryByText(/digitando\.\.\./i)).not.toBeInTheDocument();
  });

  it('keeps both WAI-ARIA tabpanels mounted, switches via keyboard/click to Mídia, loads gallery, and opens PhotoLightbox', async () => {
    globalThis.WebSocket = MockWebSocket as unknown as typeof WebSocket;

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url === '/api/auth/me') {
          return jsonResponse({ user: thiagoUser });
        }
        if (url === '/api/avatars/profiles') {
          return jsonResponse({ profiles: avatarProfiles });
        }
        if (url.startsWith('/api/chat/messages')) {
          return jsonResponse({ messages: initialMessages, nextCursor: null });
        }
        if (url === '/api/chat/read') {
          return jsonResponse({
            readAt: '2026-12-28T18:10:00.000Z',
            updatedCount: 1,
          });
        }
        if (url.startsWith('/api/chat/media')) {
          return jsonResponse({ items: sharedMediaItems });
        }
        return new Response(null, { status: 404 });
      });

    const user = userEvent.setup();
    renderChatPage();

    expect(
      await screen.findByText('Foi ótimo! Olha essa foto.'),
    ).toBeInTheDocument();

    // Both tabpanels are mounted simultaneously in DOM
    const allPanels = screen.getAllByRole('tabpanel', { hidden: true });
    expect(allPanels).toHaveLength(2);

    const conversationTab = screen.getByRole('tab', { name: /conversa/i });
    const mediaTab = screen.getByRole('tab', { name: /mídia/i });
    const conversationPanelId = conversationTab.getAttribute('aria-controls');
    const mediaPanelId = mediaTab.getAttribute('aria-controls');
    expect(conversationPanelId).toBeTruthy();
    expect(mediaPanelId).toBeTruthy();

    const conversationPanel = document.getElementById(conversationPanelId!)!;
    const mediaPanel = document.getElementById(mediaPanelId!)!;
    expect(conversationPanel).not.toHaveAttribute('hidden');
    expect(mediaPanel).toHaveAttribute('hidden');

    // Open PhotoLightbox from bubble photo
    const bubblePhotoBtn = within(conversationPanel).getByRole('button', {
      name: /abrir foto/i,
    });
    await user.click(bubblePhotoBtn);
    const bubbleDialog = await screen.findByRole('dialog', {
      name: /visualizador de fotos/i,
    });
    expect(within(bubbleDialog).getByText('1 / 1')).toBeInTheDocument();
    await user.click(
      within(bubbleDialog).getByRole('button', { name: /fechar foto/i }),
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Switch to Mídia tab via keyboard ArrowRight
    conversationTab.focus();
    fireEvent.keyDown(conversationTab, { key: 'ArrowRight' });

    expect(mediaTab).toHaveAttribute('aria-selected', 'true');
    expect(mediaPanel).not.toHaveAttribute('hidden');
    expect(conversationPanel).toHaveAttribute('hidden');
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/chat/media?limit=60',
      expect.objectContaining({ credentials: 'include' }),
    );

    const mediaButtons = await within(mediaPanel).findAllByRole('button', {
      name: /abrir foto/i,
    });
    expect(mediaButtons).toHaveLength(2);

    // Open PhotoLightbox from Mídia 3-column grid
    await user.click(mediaButtons[1]!);
    const gridDialog = await screen.findByRole('dialog', {
      name: /visualizador de fotos/i,
    });
    expect(within(gridDialog).getByText('2 / 2')).toBeInTheDocument();

    // Switch back via ArrowLeft
    await user.click(
      within(gridDialog).getByRole('button', { name: /fechar foto/i }),
    );
    mediaTab.focus();
    fireEvent.keyDown(mediaTab, { key: 'ArrowLeft' });
    expect(conversationTab).toHaveAttribute('aria-selected', 'true');
    expect(conversationPanel).not.toHaveAttribute('hidden');
  });

  it('preserves succeeded photos on partial upload failure via Promise.allSettled and sends only succeeded mediaIds', async () => {
    globalThis.WebSocket = MockWebSocket as unknown as typeof WebSocket;

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const url = typeof input === 'string' ? input : input.toString();
        const method = init?.method ?? 'GET';

        if (url === '/api/auth/me') {
          return jsonResponse({ user: thiagoUser });
        }
        if (url === '/api/avatars/profiles') {
          return jsonResponse({ profiles: avatarProfiles });
        }
        if (url.startsWith('/api/chat/messages') && method === 'GET') {
          return jsonResponse({ messages: [], nextCursor: null });
        }
        if (url === '/api/chat/read' && method === 'POST') {
          return jsonResponse({
            readAt: '2026-12-28T18:10:00.000Z',
            updatedCount: 0,
          });
        }
        if (url === '/api/media/upload' && method === 'POST') {
          const form = init?.body as FormData;
          const file = form.get('file') as File;
          expect(form.get('scope')).toBe('private_chat');

          if (file.name === 'bad.png') {
            return jsonResponse({ error: 'Formato inválido' }, 400);
          }
          return jsonResponse(
            {
              id: 'uploaded-ok-1',
              url: '/api/media/uploaded-ok-1',
              mimeType: 'image/png',
              width: 800,
              height: 800,
              sizeBytes: 1234,
            },
            201,
          );
        }
        if (url === '/api/chat/messages' && method === 'POST') {
          const payload = JSON.parse(String(init?.body ?? '{}')) as {
            body: string;
            mediaIds: string[];
          };
          return jsonResponse(
            {
              id: 'msg-photo-1',
              sender: thiagoSender,
              body: payload.body,
              media: [
                {
                  id: 'uploaded-ok-1',
                  url: '/api/media/uploaded-ok-1',
                  width: 800,
                  height: 800,
                },
              ],
              readAt: null,
              createdAt: '2026-12-28T18:20:00.000Z',
            },
            201,
          );
        }
        return new Response(null, { status: 404 });
      });

    const user = userEvent.setup();
    renderChatPage();

    expect(
      await screen.findByText(/nenhuma mensagem ainda/i),
    ).toBeInTheDocument();

    const fileInput = screen.getByLabelText(/selecionar fotos para o chat/i);
    const okFile = new File(['ok'], 'good.png', { type: 'image/png' });
    const badFile = new File(['bad'], 'bad.png', { type: 'image/png' });

    await user.upload(fileInput, [okFile, badFile]);

    const alert = await screen.findByRole('alert');
    expect(alert.className).not.toMatch(/pink/i);
    expect(alert).toHaveTextContent(/1 foto não pôde ser enviada/i);

    expect(
      screen.getByRole('img', { name: /foto anexada 1/i }),
    ).toHaveAttribute('src', '/api/media/uploaded-ok-1');

    await user.click(screen.getByRole('button', { name: /enviar mensagem/i }));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/chat/messages',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ body: '', mediaIds: ['uploaded-ok-1'] }),
        }),
      );
    });
  });

  it('suppresses empty states on initial fetch failure and retries cleanly', async () => {
    globalThis.WebSocket = MockWebSocket as unknown as typeof WebSocket;

    let msgAttempts = 0;
    let mediaAttempts = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/auth/me') {
        return jsonResponse({ user: thiagoUser });
      }
      if (url === '/api/avatars/profiles') {
        return jsonResponse({ profiles: avatarProfiles });
      }
      if (url.startsWith('/api/chat/messages')) {
        msgAttempts += 1;
        if (msgAttempts === 1) {
          return jsonResponse({ error: 'Falha ao carregar mensagens' }, 500);
        }
        return jsonResponse({ messages: initialMessages, nextCursor: null });
      }
      if (url === '/api/chat/read') {
        return jsonResponse({
          readAt: '2026-12-28T18:10:00.000Z',
          updatedCount: 1,
        });
      }
      if (url.startsWith('/api/chat/media')) {
        mediaAttempts += 1;
        if (mediaAttempts === 1) {
          return jsonResponse({ error: 'Falha ao carregar galeria' }, 500);
        }
        return jsonResponse({ items: sharedMediaItems });
      }
      return new Response(null, { status: 404 });
    });

    const user = userEvent.setup();
    renderChatPage();

    const msgAlert = await screen.findByRole('alert');
    expect(msgAlert).toHaveTextContent('Falha ao carregar mensagens');
    expect(msgAlert.className).not.toMatch(/pink/i);
    expect(
      screen.queryByText(/nenhuma mensagem ainda/i),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /adicionar fotos/i }),
    ).toBeDisabled();
    expect(
      screen.getByRole('textbox', { name: /^mensagem$/i }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: /enviar mensagem/i }),
    ).toBeDisabled();

    await user.click(
      within(msgAlert).getByRole('button', { name: 'Tentar novamente' }),
    );
    expect(
      await screen.findByText('Oi amor, como foi o dia?'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /adicionar fotos/i }),
    ).toBeEnabled();
    expect(
      screen.getByRole('textbox', { name: /^mensagem$/i }),
    ).toBeEnabled();

    // Also verify Mídia tab suppresses empty state on error and supports retry
    await user.click(screen.getByRole('tab', { name: /mídia/i }));
    const mediaAlert = await screen.findByRole('alert');
    expect(mediaAlert).toHaveTextContent('Falha ao carregar galeria');
    expect(mediaAlert.className).not.toMatch(/pink/i);
    expect(
      screen.queryByText(/nenhuma foto compartilhada ainda/i),
    ).not.toBeInTheDocument();

    await user.click(
      within(mediaAlert).getByRole('button', { name: 'Tentar novamente' }),
    );
    const mediaPanel = document.getElementById(
      screen.getByRole('tab', { name: /mídia/i }).getAttribute('aria-controls')!,
    )!;
    expect(
      await within(mediaPanel).findAllByRole('button', { name: /abrir foto/i }),
    ).toHaveLength(2);
  });

  it('loads older messages via cursor pagination without duplicating', async () => {
    globalThis.WebSocket = MockWebSocket as unknown as typeof WebSocket;

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url === '/api/auth/me') {
          return jsonResponse({ user: thiagoUser });
        }
        if (url === '/api/avatars/profiles') {
          return jsonResponse({ profiles: avatarProfiles });
        }
        if (url === '/api/chat/messages?limit=30') {
          return jsonResponse({
            messages: initialMessages,
            nextCursor: 'msg-1',
          });
        }
        if (url === '/api/chat/messages?before=msg-1&limit=30') {
          return jsonResponse({
            messages: [
              {
                id: 'msg-0',
                sender: nathalySender,
                body: 'Bom dia!',
                media: [],
                readAt: '2026-12-28T10:00:00.000Z',
                createdAt: '2026-12-28T09:00:00.000Z',
              },
              initialMessages[0]!,
            ],
            nextCursor: null,
          });
        }
        if (url === '/api/chat/read') {
          return jsonResponse({
            readAt: '2026-12-28T18:10:00.000Z',
            updatedCount: 1,
          });
        }
        return new Response(null, { status: 404 });
      });

    const user = userEvent.setup();
    renderChatPage();

    const loadMoreBtn = await screen.findByRole('button', {
      name: /carregar mensagens anteriores/i,
    });
    await user.click(loadMoreBtn);

    expect(await screen.findByText('Bom dia!')).toBeInTheDocument();
    expect(screen.getAllByText('Oi amor, como foi o dia?')).toHaveLength(1);
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/chat/messages?before=msg-1&limit=30',
      expect.objectContaining({ credentials: 'include' }),
    );
    expect(
      screen.queryByRole('button', { name: /carregar mensagens anteriores/i }),
    ).not.toBeInTheDocument();
  });

  it('does not call POST /api/chat/read after unmount when initial load or WS chat_message resolves late', async () => {
    globalThis.WebSocket = MockWebSocket as unknown as typeof WebSocket;
    setVisibilityState('visible');

    let resolveMessages!: (res: Response) => void;
    const deferredMessages = new Promise<Response>((resolve) => {
      resolveMessages = resolve;
    });

    let readCalls = 0;
    let messagesRequested = false;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';

      if (url === '/api/auth/me') {
        return jsonResponse({ user: thiagoUser });
      }
      if (url === '/api/avatars/profiles') {
        return jsonResponse({ profiles: avatarProfiles });
      }
      if (url.startsWith('/api/chat/messages') && method === 'GET') {
        messagesRequested = true;
        return deferredMessages;
      }
      if (url === '/api/chat/read' && method === 'POST') {
        readCalls += 1;
        return jsonResponse({
          readAt: '2026-12-28T18:10:00.000Z',
          updatedCount: 1,
        });
      }
      return new Response(null, { status: 404 });
    });

    const { rerender } = renderChatPage(true);

    await waitFor(() => {
      expect(messagesRequested).toBe(true);
      expect(MockWebSocket.instances).toHaveLength(1);
    });
    const socket = MockWebSocket.instances[0]!;
    act(() => {
      socket.triggerOpen();
    });

    // Navigate away while GET /api/chat/messages is still in flight
    rerender(
      <MemoryRouter initialEntries={['/app/nos']}>
        <AuthProvider>
          <RealtimeProvider>
            <div>Outra rota</div>
          </RealtimeProvider>
        </AuthProvider>
      </MemoryRouter>,
    );

    // Late resolution of initial fetch + late WS message must NOT call POST /api/chat/read
    await act(async () => {
      resolveMessages(
        jsonResponse({ messages: initialMessages, nextCursor: null }),
      );
      socket.emitMessage({
        type: 'chat_message',
        message: {
          id: 'msg-late',
          sender: nathalySender,
          body: 'Chegou depois que você saiu',
          media: [],
          readAt: null,
          createdAt: '2026-12-28T18:30:00.000Z',
        },
      });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(readCalls).toBe(0);
    expect(socket.sent).toContainEqual({ type: 'chat_focus', focused: false });
  });

  it('catches up missed messages on WebSocket reconnect without duplicating existing or older paginated messages', async () => {
    globalThis.WebSocket = MockWebSocket as unknown as typeof WebSocket;
    setVisibilityState('visible');

    let messageGetCalls = 0;
    let readCalls = 0;

    const olderMsg: ChatMessageDto = {
      id: 'msg-0',
      sender: nathalySender,
      body: 'Mensagem antiga paginada',
      media: [],
      readAt: '2026-12-28T10:00:00.000Z',
      createdAt: '2026-12-28T09:00:00.000Z',
    };
    const missedMsg: ChatMessageDto = {
      id: 'msg-missed',
      sender: nathalySender,
      body: 'Chegou enquanto caiu',
      media: [],
      readAt: null,
      createdAt: '2026-12-28T18:20:00.000Z',
    };

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const url = typeof input === 'string' ? input : input.toString();
        const method = init?.method ?? 'GET';

        if (url === '/api/auth/me') {
          return jsonResponse({ user: thiagoUser });
        }
        if (url === '/api/avatars/profiles') {
          return jsonResponse({ profiles: avatarProfiles });
        }
        if (url === '/api/chat/messages?limit=30' && method === 'GET') {
          messageGetCalls += 1;
          if (messageGetCalls === 1) {
            return jsonResponse({
              messages: initialMessages,
              nextCursor: 'msg-1',
            });
          }
          return jsonResponse({
            messages: [...initialMessages, missedMsg],
            nextCursor: 'msg-1',
          });
        }
        if (
          url === '/api/chat/messages?before=msg-1&limit=30' &&
          method === 'GET'
        ) {
          return jsonResponse({
            messages: [olderMsg],
            nextCursor: null,
          });
        }
        if (url === '/api/chat/read' && method === 'POST') {
          readCalls += 1;
          return jsonResponse({
            readAt: '2026-12-28T18:21:00.000Z',
            updatedCount: 1,
          });
        }
        return new Response(null, { status: 404 });
      });

    const user = userEvent.setup();
    renderChatPage();

    expect(
      await screen.findByText('Oi amor, como foi o dia?'),
    ).toBeInTheDocument();

    // Load older paginated message so we verify reconnect merge keeps it intact
    await user.click(
      screen.getByRole('button', { name: /carregar mensagens anteriores/i }),
    );
    expect(
      await screen.findByText('Mensagem antiga paginada'),
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(MockWebSocket.instances).toHaveLength(1);
    });
    const firstSocket = MockWebSocket.instances[0]!;
    act(() => {
      firstSocket.triggerOpen();
    });
    // Initial open must NOT trigger a redundant catch-up fetch
    expect(messageGetCalls).toBe(1);

    const readCallsBeforeDisconnect = readCalls;

    // Simulate disconnect and reconnect via RealtimeProvider timer
    vi.useFakeTimers();
    act(() => {
      firstSocket.readyState = 3;
      firstSocket.onclose?.(new CloseEvent('close'));
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_100);
    });

    expect(MockWebSocket.instances).toHaveLength(2);
    const secondSocket = MockWebSocket.instances[1]!;

    vi.useRealTimers();
    await act(async () => {
      secondSocket.triggerOpen();
      await Promise.resolve();
    });

    expect(await screen.findByText('Chegou enquanto caiu')).toBeInTheDocument();
    expect(messageGetCalls).toBe(2);
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/chat/messages?limit=30',
      expect.objectContaining({ credentials: 'include' }),
    );
    expect(screen.getAllByText('Oi amor, como foi o dia?')).toHaveLength(1);
    expect(screen.getByText('Mensagem antiga paginada')).toBeInTheDocument();
    await waitFor(() => {
      expect(readCalls).toBeGreaterThan(readCallsBeforeDisconnect);
    });

    // Verify chronological DOM ordering: olderMsg < msg-1 < msg-2 < missedMsg
    const articles = screen.getAllByRole('article');
    expect(articles.map((el) => el.textContent ?? '')).toEqual([
      expect.stringContaining('Mensagem antiga paginada'),
      expect.stringContaining('Oi amor, como foi o dia?'),
      expect.stringContaining('Foi ótimo! Olha essa foto.'),
      expect.stringContaining('Chegou enquanto caiu'),
    ]);
  });

  it('omits "As demais foram mantidas." when all uploaded photos fail and ignores Enter while IME is composing', async () => {
    globalThis.WebSocket = MockWebSocket as unknown as typeof WebSocket;

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const url = typeof input === 'string' ? input : input.toString();
        const method = init?.method ?? 'GET';
        if (url === '/api/auth/me') {
          return jsonResponse({ user: thiagoUser });
        }
        if (url === '/api/avatars/profiles') {
          return jsonResponse({ profiles: avatarProfiles });
        }
        if (url.startsWith('/api/chat/messages') && method === 'GET') {
          return jsonResponse({ messages: [], nextCursor: null });
        }
        if (url === '/api/chat/read' && method === 'POST') {
          return jsonResponse({
            readAt: '2026-12-28T18:10:00.000Z',
            updatedCount: 0,
          });
        }
        if (url === '/api/media/upload' && method === 'POST') {
          return jsonResponse({ error: 'Formato inválido' }, 400);
        }
        return new Response(null, { status: 404 });
      });

    const user = userEvent.setup();
    renderChatPage();

    expect(
      await screen.findByText(/nenhuma mensagem ainda/i),
    ).toBeInTheDocument();

    const fileInput = screen.getByLabelText(/selecionar fotos para o chat/i);
    await user.upload(
      fileInput,
      new File(['bad'], 'bad.png', { type: 'image/png' }),
    );
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/1 foto não pôde ser enviada/i);
    expect(alert).not.toHaveTextContent(/As demais foram mantidas/i);

    const textarea = screen.getByRole('textbox', { name: /^mensagem$/i });
    await user.type(textarea, 'Teste IME');
    fireEvent.keyDown(textarea, { key: 'Enter', isComposing: true });
    expect(fetchSpy).not.toHaveBeenCalledWith(
      '/api/chat/messages',
      expect.objectContaining({ method: 'POST' }),
    );
  });
});
