/// <reference lib="webworker" />
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { toSafeSameOriginPath } from './lib/safe-path';

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{
    revision: string | null;
    url: string;
  }>;
};

interface PushPayload {
  title?: string;
  body?: string;
  deepLink?: string;
  tag?: string;
}

cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('/index.html'), {
    denylist: [/^\/api(?:\/|$)/, /^\/\.well-known(?:\/|$)/],
  }),
);

self.addEventListener('install', () => {
  void self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload: PushPayload = {};

  if (event.data) {
    try {
      const parsed: unknown = event.data.json();
      if (parsed && typeof parsed === 'object') {
        payload = parsed as PushPayload;
      }
    } catch {
      payload = { body: event.data.text() };
    }
  }

  const title =
    typeof payload.title === 'string' && payload.title.trim().length > 0
      ? payload.title
      : 'Nós';
  const body = typeof payload.body === 'string' ? payload.body : '';
  const deepLink = toSafeSameOriginPath(payload.deepLink, self.location.origin);

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: typeof payload.tag === 'string' ? payload.tag : undefined,
      data: { deepLink },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const data = event.notification.data as { deepLink?: string } | undefined;
  const targetPath = toSafeSameOriginPath(data?.deepLink, self.location.origin);
  const targetUrl = new URL(targetPath, self.location.origin).href;

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(async (windowClients) => {
        for (const client of windowClients) {
          let isSameOrigin = false;
          try {
            isSameOrigin = new URL(client.url).origin === self.location.origin;
          } catch {
            isSameOrigin = false;
          }

          if (isSameOrigin && 'focus' in client) {
            if ('navigate' in client && client.url !== targetUrl) {
              await client.navigate(targetUrl);
            }
            return client.focus();
          }
        }
        return self.clients.openWindow(targetUrl);
      }),
  );
});
