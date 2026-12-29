import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from './AuthContext';
import { RealtimeProvider, useRealtime } from './RealtimeContext';

const thiagoUser = {
  id: 'u-thiago',
  username: 'thiago' as const,
  displayName: 'Thiago',
};

class MockWebSocket {
  static OPEN = 1;
  static instances: MockWebSocket[] = [];

  url: string;
  readyState = 0;
  closeCalls = 0;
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
    this.closeCalls += 1;
    this.readyState = 3;
    this.onclose?.({} as CloseEvent);
  }

  triggerOpen() {
    this.readyState = MockWebSocket.OPEN;
    this.onopen?.({} as Event);
  }

  triggerUnexpectedClose() {
    this.readyState = 3;
    this.onclose?.({} as CloseEvent);
  }
}

function Harness() {
  const { user, logout } = useAuth();
  const { status } = useRealtime();
  return (
    <div>
      <span data-testid="auth-user">{user ? user.username : 'none'}</span>
      <span data-testid="ws-status">{status}</span>
      <button type="button" onClick={() => void logout()}>
        Sair
      </button>
    </div>
  );
}

const originalWebSocket = globalThis.WebSocket;

function mockAuthFetch() {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url === '/api/auth/me') {
      return new Response(JSON.stringify({ user: thiagoUser }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url === '/api/auth/logout') {
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(null, { status: 404 });
  });
}

async function flushMicrotasks() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  MockWebSocket.instances = [];
  globalThis.WebSocket = MockWebSocket as unknown as typeof WebSocket;
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  globalThis.WebSocket = originalWebSocket;
});

describe('RealtimeContext', () => {
  it('closes the socket cleanly on unmount and cancels any pending reconnect timer', async () => {
    mockAuthFetch();
    const { unmount } = render(
      <AuthProvider>
        <RealtimeProvider>
          <Harness />
        </RealtimeProvider>
      </AuthProvider>,
    );

    await flushMicrotasks();
    expect(MockWebSocket.instances).toHaveLength(1);
    const first = MockWebSocket.instances[0]!;
    expect(first.url).toMatch(/\/api\/ws$/);

    // Unexpected close schedules a 1s reconnect timer, then unmount cancels it.
    act(() => {
      first.triggerUnexpectedClose();
    });
    unmount();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(MockWebSocket.instances).toHaveLength(1);
  });

  it('closes the socket on unmount when open', async () => {
    mockAuthFetch();
    const { unmount } = render(
      <AuthProvider>
        <RealtimeProvider>
          <Harness />
        </RealtimeProvider>
      </AuthProvider>,
    );

    await flushMicrotasks();
    const first = MockWebSocket.instances[0]!;
    act(() => {
      first.triggerOpen();
    });
    expect(screen.getByTestId('ws-status')).toHaveTextContent('open');

    unmount();
    expect(first.closeCalls).toBe(1);
  });

  it('closes the socket and cancels pending reconnect timer on logout', async () => {
    mockAuthFetch();
    render(
      <AuthProvider>
        <RealtimeProvider>
          <Harness />
        </RealtimeProvider>
      </AuthProvider>,
    );

    await flushMicrotasks();
    expect(MockWebSocket.instances).toHaveLength(1);
    const first = MockWebSocket.instances[0]!;

    // Trigger open then logout while connected.
    act(() => {
      first.triggerOpen();
    });
    expect(screen.getByTestId('auth-user')).toHaveTextContent('thiago');

    fireEvent.click(screen.getByRole('button', { name: 'Sair' }));
    await flushMicrotasks();

    expect(screen.getByTestId('auth-user')).toHaveTextContent('none');
    expect(screen.getByTestId('ws-status')).toHaveTextContent('closed');
    expect(first.closeCalls).toBe(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(MockWebSocket.instances).toHaveLength(1);
  });

  it('reconnects with capped exponential backoff (1s -> 2s -> 4s -> 8s -> 16s -> 30s -> 30s) and resets after open', async () => {
    mockAuthFetch();
    render(
      <AuthProvider>
        <RealtimeProvider>
          <Harness />
        </RealtimeProvider>
      </AuthProvider>,
    );

    await flushMicrotasks();
    expect(MockWebSocket.instances).toHaveLength(1);

    const expectedDelays = [1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000];
    for (let i = 0; i < expectedDelays.length; i += 1) {
      const delay = expectedDelays[i]!;
      const countBefore = MockWebSocket.instances.length;
      const current = MockWebSocket.instances[countBefore - 1]!;

      act(() => {
        current.triggerUnexpectedClose();
      });

      await act(async () => {
        await vi.advanceTimersByTimeAsync(delay - 1);
      });
      expect(MockWebSocket.instances).toHaveLength(countBefore);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
      expect(MockWebSocket.instances).toHaveLength(countBefore + 1);
    }

    // Opening resets backoff back to 1s.
    const latest = MockWebSocket.instances[MockWebSocket.instances.length - 1]!;
    const countAtOpen = MockWebSocket.instances.length;
    act(() => {
      latest.triggerOpen();
    });
    act(() => {
      latest.triggerUnexpectedClose();
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(999);
    });
    expect(MockWebSocket.instances).toHaveLength(countAtOpen);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(MockWebSocket.instances).toHaveLength(countAtOpen + 1);
  });

  it('cancels a pending reconnect timer when logging out before backoff fires', async () => {
    mockAuthFetch();
    render(
      <AuthProvider>
        <RealtimeProvider>
          <Harness />
        </RealtimeProvider>
      </AuthProvider>,
    );

    await flushMicrotasks();
    const first = MockWebSocket.instances[0]!;
    act(() => {
      first.triggerUnexpectedClose();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Sair' }));
    await flushMicrotasks();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(MockWebSocket.instances).toHaveLength(1);
  });

  it('reconnects immediately when document becomes visible while in backoff and resets backoff', async () => {
    const originalVisibility = Object.getOwnPropertyDescriptor(
      document,
      'visibilityState',
    );
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });

    try {
      mockAuthFetch();
      render(
        <AuthProvider>
          <RealtimeProvider>
            <Harness />
          </RealtimeProvider>
        </AuthProvider>,
      );

      await flushMicrotasks();
      expect(MockWebSocket.instances).toHaveLength(1);

      // Push into 30s backoff by closing repeatedly.
      const delays = [1_000, 2_000, 4_000, 8_000, 16_000];
      for (const delay of delays) {
        const current =
          MockWebSocket.instances[MockWebSocket.instances.length - 1]!;
        act(() => {
          current.triggerUnexpectedClose();
        });
        await act(async () => {
          await vi.advanceTimersByTimeAsync(delay);
        });
      }

      const countBeforeClose = MockWebSocket.instances.length;
      const latest = MockWebSocket.instances[countBeforeClose - 1]!;
      act(() => {
        latest.triggerUnexpectedClose();
      });

      // Hidden visibilitychange must NOT trigger reconnect.
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'hidden',
      });
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      expect(MockWebSocket.instances).toHaveLength(countBeforeClose);

      // Becoming visible reconnects immediately without waiting out 30s backoff.
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'visible',
      });
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      expect(MockWebSocket.instances).toHaveLength(countBeforeClose + 1);

      // Backoff was reset to 1s (not 30s).
      const wokenSocket =
        MockWebSocket.instances[MockWebSocket.instances.length - 1]!;
      act(() => {
        wokenSocket.triggerUnexpectedClose();
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(999);
      });
      expect(MockWebSocket.instances).toHaveLength(countBeforeClose + 1);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
      expect(MockWebSocket.instances).toHaveLength(countBeforeClose + 2);
    } finally {
      if (originalVisibility) {
        Object.defineProperty(document, 'visibilityState', originalVisibility);
      } else {
        Reflect.deleteProperty(document, 'visibilityState');
      }
    }
  });

  it('reconnects immediately when window fires online while in backoff and cleans up wake listeners on unmount', async () => {
    mockAuthFetch();
    const { unmount } = render(
      <AuthProvider>
        <RealtimeProvider>
          <Harness />
        </RealtimeProvider>
      </AuthProvider>,
    );

    await flushMicrotasks();
    expect(MockWebSocket.instances).toHaveLength(1);

    // Push into longer backoff.
    const delays = [1_000, 2_000, 4_000, 8_000, 16_000];
    for (const delay of delays) {
      const current =
        MockWebSocket.instances[MockWebSocket.instances.length - 1]!;
      act(() => {
        current.triggerUnexpectedClose();
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(delay);
      });
    }

    const countBeforeClose = MockWebSocket.instances.length;
    const latest = MockWebSocket.instances[countBeforeClose - 1]!;
    act(() => {
      latest.triggerUnexpectedClose();
    });

    // Online event immediately reconnects without waiting out 30s timer.
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(MockWebSocket.instances).toHaveLength(countBeforeClose + 1);

    // Unmount cleans up both visibilitychange and online listeners.
    unmount();
    const countAfterUnmount = MockWebSocket.instances.length;
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('online'));
    });
    expect(MockWebSocket.instances).toHaveLength(countAfterUnmount);
  });

  it('ignores late onclose from a replaced CLOSED socket so the newly woken socket stays open', async () => {
    mockAuthFetch();
    render(
      <AuthProvider>
        <RealtimeProvider>
          <Harness />
        </RealtimeProvider>
      </AuthProvider>,
    );

    await flushMicrotasks();
    expect(MockWebSocket.instances).toHaveLength(1);
    const staleSocket = MockWebSocket.instances[0]!;
    const staleOnClose = staleSocket.onclose;
    expect(typeof staleOnClose).toBe('function');

    // Simulate OS sleep marking readyState=CLOSED before delivering onclose.
    staleSocket.readyState = 3;

    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(MockWebSocket.instances).toHaveLength(2);
    const replacementSocket = MockWebSocket.instances[1]!;

    // Old socket's handler was detached during replacement.
    expect(staleSocket.onclose).toBeNull();

    act(() => {
      replacementSocket.triggerOpen();
    });
    expect(screen.getByTestId('ws-status')).toHaveTextContent('open');

    // Even if a previously captured onclose callback fires late, replacement stays open.
    act(() => {
      staleOnClose?.({} as CloseEvent);
    });
    expect(screen.getByTestId('ws-status')).toHaveTextContent('open');
    expect(replacementSocket.closeCalls).toBe(0);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(MockWebSocket.instances).toHaveLength(2);
  });
});
