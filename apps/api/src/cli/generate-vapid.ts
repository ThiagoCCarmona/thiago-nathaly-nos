import webpush from 'web-push';
import { isDirectExecution } from '../lib/is-direct-execution.js';

export interface VapidKeyPair {
  publicKey: string;
  privateKey: string;
}

/** Generates a fresh VAPID key pair for Web Push notifications. */
export function generateVapidKeys(): VapidKeyPair {
  return webpush.generateVAPIDKeys();
}

if (isDirectExecution(import.meta.filename)) {
  const { publicKey, privateKey } = generateVapidKeys();
  console.log(`VAPID_PUBLIC_KEY=${publicKey}`);
  console.log(`VAPID_PRIVATE_KEY=${privateKey}`);
}
