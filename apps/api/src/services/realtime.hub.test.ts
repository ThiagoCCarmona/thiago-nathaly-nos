import { describe, expect, it, vi } from 'vitest';
import type { AuthUser, WsServerEvent } from '@nos/shared';
import { createRealtimeHub, type WsLike } from './realtime.hub.js';

const thiago: AuthUser = {
  id: '11111111-1111-4111-8111-111111111111',
  username: 'thiago',
  displayName: 'Thiago',
};

const nathaly: AuthUser = {
  id: '22222222-2222-4222-8222-222222222222',
  username: 'nathaly',
  displayName: 'Nathaly',
};

function createMockSocket(options: { readyState?: number; throws?: boolean } = {}) {
  const send = vi.fn((_data: string) => {
    if (options.throws) {
      throw new Error('socket write failed');
    }
  });
  const socket: WsLike = {
    readyState: options.readyState ?? 1,
    send,
  };
  return { socket, send };
}

describe('RealtimeHub', () => {
  it('tracks multiple connections per user and keeps isChatFocused true until all focused connections blur or disconnect', () => {
    const hub = createRealtimeHub();
    const tab1 = createMockSocket();
    const tab2 = createMockSocket();
    const nathalyTab = createMockSocket();

    const unregisterTab1 = hub.registerConnection(thiago, tab1.socket, 'tab-1');
    const unregisterTab2 = hub.registerConnection(thiago, tab2.socket, 'tab-2');
    const unregisterNathaly = hub.registerConnection(nathaly, nathalyTab.socket, 'n-1');

    expect(hub.isChatFocused(thiago.id)).toBe(false);
    expect(hub.isChatFocused(nathaly.id)).toBe(false);

    hub.setChatFocused(thiago.id, 'tab-1', true);
    hub.setChatFocused(thiago.id, 'tab-2', true);
    expect(hub.isChatFocused(thiago.id)).toBe(true);

    // Blurring one tab must keep user focused while the second tab is still focused.
    hub.setChatFocused(thiago.id, 'tab-1', false);
    expect(hub.isChatFocused(thiago.id)).toBe(true);

    // Unregistering the last focused tab clears focus (and calling unregister twice is safe).
    unregisterTab2();
    unregisterTab2();
    expect(hub.isChatFocused(thiago.id)).toBe(false);

    // Late chat_focus=true on an unregistered connection must not leak focus.
    hub.setChatFocused(thiago.id, 'tab-2', true);
    expect(hub.isChatFocused(thiago.id)).toBe(false);

    // Focusing tab1 and disconnecting it also clears focus.
    hub.setChatFocused(thiago.id, 'tab-1', true);
    expect(hub.isChatFocused(thiago.id)).toBe(true);
    unregisterTab1();
    expect(hub.isChatFocused(thiago.id)).toBe(false);

    unregisterNathaly();
  });

  it('unicasts, broadcasts, and broadcastsToOthers safely even when a socket throws or is not open', () => {
    const hub = createRealtimeHub();
    const broken = createMockSocket({ throws: true });
    const closed = createMockSocket({ readyState: 3 });
    const healthyThiago = createMockSocket();
    const healthyNathaly = createMockSocket();

    hub.registerConnection(thiago, broken.socket, 't-broken');
    hub.registerConnection(thiago, closed.socket, 't-closed');
    const unregisterThiago = hub.registerConnection(
      thiago,
      healthyThiago.socket,
      't-ok',
    );
    hub.registerConnection(nathaly, healthyNathaly.socket, 'n-ok');

    const pong: WsServerEvent = { type: 'pong' };
    expect(() => hub.sendToUser(thiago.id, pong)).not.toThrow();
    expect(broken.send).toHaveBeenCalledTimes(1);
    expect(closed.send).not.toHaveBeenCalled();
    expect(healthyThiago.send).toHaveBeenCalledWith(JSON.stringify(pong));
    expect(healthyNathaly.send).not.toHaveBeenCalled();

    const typing: WsServerEvent = {
      type: 'chat_typing',
      username: 'thiago',
      isTyping: true,
    };
    hub.broadcastToOthers(thiago.id, typing);
    expect(healthyThiago.send).toHaveBeenCalledTimes(1);
    expect(healthyNathaly.send).toHaveBeenCalledWith(JSON.stringify(typing));

    const broadcastEvent: WsServerEvent = {
      type: 'chat_read',
      readerUsername: 'nathaly',
      readAt: '2026-12-28T20:00:00.000Z',
    };
    expect(() => hub.broadcast(broadcastEvent)).not.toThrow();
    expect(healthyThiago.send).toHaveBeenCalledWith(JSON.stringify(broadcastEvent));
    expect(healthyNathaly.send).toHaveBeenCalledWith(JSON.stringify(broadcastEvent));

    // Unregistered connection stops receiving broadcasts.
    unregisterThiago();
    healthyThiago.send.mockClear();
    healthyNathaly.send.mockClear();
    hub.broadcast(pong);
    expect(healthyThiago.send).not.toHaveBeenCalled();
    expect(healthyNathaly.send).toHaveBeenCalledWith(JSON.stringify(pong));
  });
});
