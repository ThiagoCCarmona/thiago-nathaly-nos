import { apiFetch } from './api';

export type PushSupportState =
  | 'unsupported'
  | 'ios_needs_install'
  | 'denied'
  | 'ready';

export function urlBase64ToUint8Array(
  base64String: string,
): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function isIosDevice(): boolean {
  try {
    const ua = navigator.userAgent ?? '';
    if (/iPhone|iPad|iPod/i.test(ua)) {
      return true;
    }
    return navigator.platform === 'MacIntel' && (navigator.maxTouchPoints ?? 0) > 1;
  } catch {
    return false;
  }
}

function isStandaloneMode(): boolean {
  try {
    const nav = navigator as Navigator & { standalone?: boolean };
    if (nav.standalone === true) {
      return true;
    }
    if (typeof window.matchMedia === 'function') {
      return window.matchMedia('(display-mode: standalone)').matches;
    }
    return false;
  } catch {
    return false;
  }
}

function detectDefaultDeviceLabel(): string {
  try {
    const ua = navigator.userAgent ?? '';
    if (/iPhone/i.test(ua)) {
      return 'iPhone';
    }
    if (/iPad/i.test(ua)) {
      return 'iPad';
    }
    if (/Android/i.test(ua)) {
      return 'Android';
    }
    return 'Navegador';
  } catch {
    return 'Navegador';
  }
}

export function getPushSupportState(): PushSupportState {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return 'unsupported';
  }

  try {
    const ios = isIosDevice();
    const standalone = isStandaloneMode();
    if (ios && !standalone) {
      return 'ios_needs_install';
    }

    const hasServiceWorker = 'serviceWorker' in navigator;
    const hasPushManager = 'PushManager' in window;
    const hasNotification = 'Notification' in window;
    if (!hasServiceWorker || !hasPushManager || !hasNotification) {
      return 'unsupported';
    }

    if (window.Notification.permission === 'denied') {
      return 'denied';
    }

    return 'ready';
  } catch {
    return 'unsupported';
  }
}

export async function getExistingPushSubscription(): Promise<PushSubscription | null> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return null;
  }
  try {
    if (
      !('serviceWorker' in navigator) ||
      typeof navigator.serviceWorker.getRegistration !== 'function'
    ) {
      return null;
    }
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration || !registration.pushManager) {
      return null;
    }
    return await registration.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function subscribeToWebPush(
  vapidPublicKey: string,
  deviceLabel?: string,
): Promise<PushSubscription> {
  const support = getPushSupportState();
  if (support === 'ios_needs_install') {
    throw new Error(
      'Instale o Nós na Tela de Início do iPhone antes de ativar notificações.',
    );
  }
  if (support === 'unsupported') {
    throw new Error('Este navegador não oferece suporte a notificações Web Push.');
  }
  if (support === 'denied') {
    throw new Error(
      'As notificações estão bloqueadas nas configurações deste aparelho.',
    );
  }

  if (window.Notification.permission !== 'granted') {
    const permission = await window.Notification.requestPermission();
    if (permission !== 'granted') {
      throw new Error('Permissão de notificações não concedida neste aparelho.');
    }
  }

  if (typeof navigator.serviceWorker.getRegistration !== 'function') {
    throw new Error('Service Worker ainda não registrado neste navegador.');
  }
  const existingRegistration = await navigator.serviceWorker.getRegistration();
  if (!existingRegistration) {
    throw new Error('Service Worker ainda não registrado neste navegador.');
  }

  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  let createdNew = false;
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
    });
    createdNew = true;
  }

  try {
    const serialized = subscription.toJSON();
    const endpoint = serialized.endpoint ?? subscription.endpoint;
    const p256dh = serialized.keys?.p256dh;
    const auth = serialized.keys?.auth;
    if (!endpoint || !p256dh || !auth) {
      throw new Error('Não foi possível ler as chaves da inscrição push.');
    }

    await apiFetch<{ ok: boolean }>('/api/push/subscribe', {
      method: 'POST',
      body: JSON.stringify({
        endpoint,
        keys: { p256dh, auth },
        deviceLabel: (deviceLabel?.trim() || detectDefaultDeviceLabel()).slice(
          0,
          80,
        ),
      }),
    });
  } catch (err) {
    if (createdNew) {
      await subscription.unsubscribe().catch(() => {});
    }
    throw err;
  }

  return subscription;
}

export async function unsubscribeFromWebPush(): Promise<void> {
  const subscription = await getExistingPushSubscription();
  if (!subscription) {
    return;
  }

  await apiFetch<{ ok: boolean }>('/api/push/subscribe', {
    method: 'DELETE',
    body: JSON.stringify({ endpoint: subscription.endpoint }),
  });

  await subscription.unsubscribe();
}
