import { afterEach, describe, expect, it, vi } from 'vitest';
import { subscribeToWebPush } from './push';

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
const originalUserAgentDescriptor = Object.getOwnPropertyDescriptor(
  navigator,
  'userAgent',
);

afterEach(() => {
  vi.restoreAllMocks();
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
  if (originalServiceWorkerDescriptor) {
    Object.defineProperty(
      navigator,
      'serviceWorker',
      originalServiceWorkerDescriptor,
    );
  } else {
    Reflect.deleteProperty(navigator, 'serviceWorker');
  }
  if (originalUserAgentDescriptor) {
    Object.defineProperty(navigator, 'userAgent', originalUserAgentDescriptor);
  } else {
    Reflect.deleteProperty(navigator, 'userAgent');
  }
});

describe('subscribeToWebPush', () => {
  const validVapidKey =
    'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U';

  it('throws immediately without hanging when no Service Worker is registered', async () => {
    Object.defineProperty(window, 'PushManager', {
      configurable: true,
      value: class PushManager {},
    });
    Object.defineProperty(window, 'Notification', {
      configurable: true,
      value: { permission: 'granted', requestPermission: vi.fn() },
    });
    const neverResolves = new Promise(() => {});
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        getRegistration: vi.fn().mockResolvedValue(undefined),
        ready: neverResolves,
      },
    });

    await expect(subscribeToWebPush(validVapidKey)).rejects.toThrow(
      /Service Worker/i,
    );
  });

  it('rolls back a newly created browser subscription if POST /api/push/subscribe fails', async () => {
    const unsubscribe = vi.fn().mockResolvedValue(true);
    const fakeSub = {
      endpoint: 'https://push.example.test/sub-1',
      toJSON: () => ({
        endpoint: 'https://push.example.test/sub-1',
        keys: { p256dh: 'key-p256dh', auth: 'key-auth' },
      }),
      unsubscribe,
    };
    const fakeReg = {
      pushManager: {
        getSubscription: vi.fn().mockResolvedValue(null),
        subscribe: vi.fn().mockResolvedValue(fakeSub),
      },
    };

    Object.defineProperty(window, 'PushManager', {
      configurable: true,
      value: class PushManager {},
    });
    Object.defineProperty(window, 'Notification', {
      configurable: true,
      value: { permission: 'granted', requestPermission: vi.fn() },
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        getRegistration: vi.fn().mockResolvedValue(fakeReg),
        ready: Promise.resolve(fakeReg),
      },
    });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: 'Erro no servidor' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await expect(subscribeToWebPush(validVapidKey)).rejects.toThrow(
      /Erro no servidor/i,
    );
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});
