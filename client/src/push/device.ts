import { useSyncExternalStore } from 'react';
import type { PushState, PushWishes } from '../../../shared/push.ts';
import { request } from '../api.ts';
import { isApple, isInstalled } from '../install.ts';

/*
 * The notifications of this phone. The browser hands out an address, the server keeps it
 * together with what this phone wants to hear about.
 */

const PATIENCE = 15_000;

/** 'install': an iPhone only does this for an app on the home screen. */
export type Ability = 'yes' | 'install' | 'denied' | 'no';

export function ability(): Ability {
  if (isApple && !isInstalled) return 'install';
  if (!('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window)) return 'no';
  return Notification.permission === 'denied' ? 'denied' : 'yes';
}

/** Undefined as long as nobody knows, null if this phone gets nothing. */
let wishes: PushWishes | null | undefined;
const listeners = new Set<() => void>();

function set(next: PushWishes | null | undefined): void {
  if (next?.timers === wishes?.timers && next?.recipes === wishes?.recipes && next?.shopping === wishes?.shopping && (next === undefined) === (wishes === undefined)) return;
  wishes = next;
  for (const listener of listeners) listener();
}

export const pushWishes = () => wishes;
export function onPushChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
export const usePushWishes = () => useSyncExternalStore(onPushChange, pushWishes);

/** Without the service worker, `ready` would wait for ever. */
const registration = (): Promise<ServiceWorkerRegistration> =>
  Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error('Mundwerk ist noch nicht ganz geladen. Schließ die App, öffne sie neu und versuch es noch einmal.')), PATIENCE);
    }),
  ]);

const toBytes = (text: string) => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (letter) => letter.charCodeAt(0));

async function subscribe(publicKey: string): Promise<PushSubscription> {
  const { pushManager } = await registration();
  const key = toBytes(publicKey);
  const existing = await pushManager.getSubscription();
  if (existing) {
    const used = existing.options.applicationServerKey;
    if (used && new Uint8Array(used).every((byte, index) => byte === key[index])) return existing;
    // Made for another server. The browser refuses a second one next to it.
    await existing.unsubscribe();
  }
  try {
    return await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  } catch {
    throw new Error('Dein Browser konnte die Mitteilungen nicht einschalten. Prüf dein Internet und versuch es noch einmal.');
  }
}

async function register(publicKey: string, wanted: PushWishes): Promise<void> {
  const subscription = await subscribe(publicKey);
  const { device } = await request<PushState>('PUT', '/push/device', { subscription: subscription.toJSON(), ...wanted });
  set(device);
}

/** At the start. The browser may have changed the address, or someone the permission. */
export async function openPush(): Promise<void> {
  if (ability() === 'install' || ability() === 'no') return;
  try {
    const { publicKey, device } = await request<PushState>('GET', '/push');
    if (device && Notification.permission !== 'granted') return await turnOff();
    set(device);
    if (device) await register(publicKey, device);
  } catch {
    // Next time. Nobody has asked for anything right now.
  }
}

/** For the page about it, which shows its own error. */
export async function loadPush(): Promise<void> {
  set((await request<PushState>('GET', '/push')).device);
}

export class DeniedError extends Error {}

/** Must be called within a tap, otherwise the browser does not ask for permission. */
export async function changePush(wanted: PushWishes): Promise<void> {
  if (!wanted.timers && !wanted.recipes && !wanted.shopping) return turnOff();
  // Before anything else: a request in between, and the tap would not count any more.
  if (Notification.permission !== 'granted' && (await Notification.requestPermission()) !== 'granted') {
    throw new DeniedError('Ohne deine Erlaubnis kann Mundwerk dir nichts schicken.');
  }
  const { publicKey } = await request<PushState>('GET', '/push');
  await register(publicKey, wanted);
}

async function turnOff(): Promise<void> {
  await request('DELETE', '/push/device');
  set(null);
  await unsubscribe();
}

async function unsubscribe(): Promise<void> {
  try {
    const known = await navigator.serviceWorker?.getRegistration();
    await (await known?.pushManager?.getSubscription())?.unsubscribe();
  } catch {
    // The server has forgotten the address anyway.
  }
}

/** After logging out. The server has already deleted the address together with the session. */
export function closePush(): void {
  const wasOn = Boolean(wishes);
  set(undefined);
  if (wasOn) void unsubscribe();
}

/** The server found out that the address is no longer good. */
export const forgetPush = () => set(null);
