import { randomUUID } from 'node:crypto';
import type { AuthUser, WsServerEvent } from '@nos/shared';

const WS_READY_STATE_OPEN = 1;

/** Minimal structural socket contract compatible with `ws.WebSocket` and unit test doubles. */
export interface WsLike {
  readonly readyState: number;
  send(data: string): void;
}

export interface RealtimeHub {
  registerConnection(
    user: AuthUser,
    socket: WsLike,
    connId?: string,
  ): () => void;
  sendToUser(userId: string, event: WsServerEvent): void;
  broadcast(event: WsServerEvent): void;
  broadcastToOthers(excludeUserId: string, event: WsServerEvent): void;
  setChatFocused(userId: string, connId: string, focused: boolean): void;
  isChatFocused(userId: string): boolean;
  onTyping?: (sender: AuthUser, isTyping: boolean) => void;
}

function sendSerialized(socket: WsLike, serialized: string): void {
  if (socket.readyState !== WS_READY_STATE_OPEN) {
    return;
  }
  try {
    socket.send(serialized);
  } catch {
    // Broken sockets must never prevent delivery to remaining connections.
  }
}

/**
 * In-memory WebSocket connection registry and chat-focus tracker for the couple.
 * Supports multiple concurrent tabs/devices per user and safe fan-out delivery.
 */
export function createRealtimeHub(): RealtimeHub {
  const connectionsByUser = new Map<string, Map<string, WsLike>>();
  const focusedByUser = new Map<string, Set<string>>();

  const hub: RealtimeHub = {
    registerConnection(
      user: AuthUser,
      socket: WsLike,
      connId: string = randomUUID(),
    ): () => void {
      let userSockets = connectionsByUser.get(user.id);
      if (!userSockets) {
        userSockets = new Map<string, WsLike>();
        connectionsByUser.set(user.id, userSockets);
      }
      userSockets.set(connId, socket);

      let unregistered = false;
      return () => {
        if (unregistered) {
          return;
        }
        unregistered = true;

        const currentSockets = connectionsByUser.get(user.id);
        if (currentSockets && currentSockets.get(connId) === socket) {
          currentSockets.delete(connId);
          if (currentSockets.size === 0) {
            connectionsByUser.delete(user.id);
          }
        }

        const focused = focusedByUser.get(user.id);
        if (focused) {
          focused.delete(connId);
          if (focused.size === 0) {
            focusedByUser.delete(user.id);
          }
        }
      };
    },

    sendToUser(userId: string, event: WsServerEvent): void {
      const userSockets = connectionsByUser.get(userId);
      if (!userSockets || userSockets.size === 0) {
        return;
      }
      const serialized = JSON.stringify(event);
      for (const socket of userSockets.values()) {
        sendSerialized(socket, serialized);
      }
    },

    broadcast(event: WsServerEvent): void {
      if (connectionsByUser.size === 0) {
        return;
      }
      const serialized = JSON.stringify(event);
      for (const userSockets of connectionsByUser.values()) {
        for (const socket of userSockets.values()) {
          sendSerialized(socket, serialized);
        }
      }
    },

    broadcastToOthers(excludeUserId: string, event: WsServerEvent): void {
      if (connectionsByUser.size === 0) {
        return;
      }
      const serialized = JSON.stringify(event);
      for (const [userId, userSockets] of connectionsByUser.entries()) {
        if (userId === excludeUserId) {
          continue;
        }
        for (const socket of userSockets.values()) {
          sendSerialized(socket, serialized);
        }
      }
    },

    setChatFocused(userId: string, connId: string, focused: boolean): void {
      if (!focused) {
        const current = focusedByUser.get(userId);
        if (!current) {
          return;
        }
        current.delete(connId);
        if (current.size === 0) {
          focusedByUser.delete(userId);
        }
        return;
      }

      if (!connectionsByUser.get(userId)?.has(connId)) {
        return;
      }
      let current = focusedByUser.get(userId);
      if (!current) {
        current = new Set<string>();
        focusedByUser.set(userId, current);
      }
      current.add(connId);
    },

    isChatFocused(userId: string): boolean {
      const current = focusedByUser.get(userId);
      return current !== undefined && current.size > 0;
    },
  };

  return hub;
}
