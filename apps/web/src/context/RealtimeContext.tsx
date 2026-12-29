import {
  wsServerEventSchema,
  type WsClientEvent,
  type WsServerEvent,
} from '@nos/shared';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useAuth } from './AuthContext';

export type RealtimeStatus = 'connecting' | 'open' | 'closed';

export type WsEventHandler<T extends WsServerEvent['type']> = (
  event: Extract<WsServerEvent, { type: T }>,
) => void;

export interface RealtimeContextValue {
  status: RealtimeStatus;
  subscribe: <T extends WsServerEvent['type']>(
    type: T,
    handler: WsEventHandler<T>,
  ) => () => void;
  send: (event: WsClientEvent) => void;
}

const RealtimeContext = createContext<RealtimeContextValue | null>(null);

const INITIAL_RECONNECT_MS = 1_000;
const MAX_RECONNECT_MS = 30_000;

type GenericListener = (event: WsServerEvent) => void;

function getWebSocketOpenState(): number {
  if (typeof WebSocket !== 'undefined' && typeof WebSocket.OPEN === 'number') {
    return WebSocket.OPEN;
  }
  return 1;
}

function getWebSocketClosedState(): number {
  if (typeof WebSocket !== 'undefined' && typeof WebSocket.CLOSED === 'number') {
    return WebSocket.CLOSED;
  }
  return 3;
}

function buildWebSocketUrl(): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/api/ws`;
}

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [status, setStatus] = useState<RealtimeStatus>('closed');
  const socketRef = useRef<WebSocket | null>(null);
  const listenersRef = useRef<Map<WsServerEvent['type'], Set<GenericListener>>>(
    new Map(),
  );

  const subscribe = useCallback(
    <T extends WsServerEvent['type']>(
      type: T,
      handler: WsEventHandler<T>,
    ): (() => void) => {
      const wrapped: GenericListener = (event) => {
        if (event.type === type) {
          handler(event as Extract<WsServerEvent, { type: T }>);
        }
      };

      let set = listenersRef.current.get(type);
      if (!set) {
        set = new Set();
        listenersRef.current.set(type, set);
      }
      set.add(wrapped);

      return () => {
        const currentSet = listenersRef.current.get(type);
        if (!currentSet) {
          return;
        }
        currentSet.delete(wrapped);
        if (currentSet.size === 0) {
          listenersRef.current.delete(type);
        }
      };
    },
    [],
  );

  const send = useCallback((event: WsClientEvent): void => {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== getWebSocketOpenState()) {
      return;
    }
    try {
      socket.send(JSON.stringify(event));
    } catch {
      // Safe no-op if socket closed between check and send.
    }
  }, []);

  const userId = user?.id ?? null;

  useEffect(() => {
    if (!userId || typeof WebSocket === 'undefined' || typeof window === 'undefined') {
      if (socketRef.current) {
        try {
          socketRef.current.close();
        } catch {
          // Ignore close errors in mock/unmounted environments.
        }
        socketRef.current = null;
      }
      setStatus('closed');
      return;
    }

    let disposed = false;
    let reconnectAttempt = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const clearReconnectTimer = () => {
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    };

    const scheduleReconnect = () => {
      if (disposed) {
        return;
      }
      clearReconnectTimer();
      const delayMs = Math.min(
        MAX_RECONNECT_MS,
        INITIAL_RECONNECT_MS * 2 ** reconnectAttempt,
      );
      reconnectAttempt += 1;
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        connect();
      }, delayMs);
    };

    const connect = () => {
      if (disposed) {
        return;
      }
      const previous = socketRef.current;
      if (previous) {
        previous.onopen = null;
        previous.onmessage = null;
        previous.onerror = null;
        previous.onclose = null;
        socketRef.current = null;
      }
      setStatus('connecting');

      let socket: WebSocket;
      try {
        socket = new WebSocket(buildWebSocketUrl());
      } catch {
        setStatus('closed');
        scheduleReconnect();
        return;
      }

      socketRef.current = socket;

      socket.onopen = () => {
        if (disposed || socketRef.current !== socket) {
          return;
        }
        reconnectAttempt = 0;
        setStatus('open');
      };

      socket.onmessage = (messageEvent) => {
        if (
          disposed ||
          socketRef.current !== socket ||
          typeof messageEvent.data !== 'string'
        ) {
          return;
        }
        let rawJson: unknown;
        try {
          rawJson = JSON.parse(messageEvent.data) as unknown;
        } catch {
          return;
        }
        const parsed = wsServerEventSchema.safeParse(rawJson);
        if (!parsed.success) {
          return;
        }
        const handlers = listenersRef.current.get(parsed.data.type);
        if (!handlers) {
          return;
        }
        for (const handler of Array.from(handlers)) {
          handler(parsed.data);
        }
      };

      socket.onerror = () => {
        // Close event handles state transition and reconnect backoff.
      };

      socket.onclose = () => {
        if (socketRef.current !== socket) {
          return;
        }
        socketRef.current = null;
        if (disposed) {
          return;
        }
        setStatus('closed');
        scheduleReconnect();
      };
    };

    const reconnectNow = () => {
      if (disposed) {
        return;
      }
      const socket = socketRef.current;
      if (!socket || socket.readyState === getWebSocketClosedState()) {
        clearReconnectTimer();
        reconnectAttempt = 0;
        connect();
      }
    };

    const handleVisibilityChange = () => {
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'visible'
      ) {
        reconnectNow();
      }
    };

    const handleOnline = () => {
      reconnectNow();
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }
    window.addEventListener('online', handleOnline);

    connect();

    return () => {
      disposed = true;
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      window.removeEventListener('online', handleOnline);
      clearReconnectTimer();
      const socket = socketRef.current;
      socketRef.current = null;
      if (socket) {
        socket.onopen = null;
        socket.onmessage = null;
        socket.onerror = null;
        socket.onclose = null;
        try {
          socket.close();
        } catch {
          // Ignore close errors during cleanup.
        }
      }
      setStatus('closed');
    };
  }, [userId]);

  const value = useMemo<RealtimeContextValue>(
    () => ({ status, subscribe, send }),
    [status, subscribe, send],
  );

  return (
    <RealtimeContext.Provider value={value}>
      {children}
    </RealtimeContext.Provider>
  );
}

export function useRealtime(): RealtimeContextValue {
  const ctx = useContext(RealtimeContext);
  if (!ctx) {
    throw new Error('useRealtime deve ser utilizado dentro de <RealtimeProvider>');
  }
  return ctx;
}
