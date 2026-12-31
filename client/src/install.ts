import { useSyncExternalStore } from 'react';

/** Chrome and its relatives send it when the app can be installed. Missing in TypeScript. */
interface InstallPrompt extends Event {
  prompt(): Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export type Place = 'iphone' | 'ipad' | 'android' | 'other';

const { userAgent, maxTouchPoints } = navigator;
// An iPad calls itself a Mac, but no Mac has a touch screen.
const isIPad = /iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
export const place: Place = /iPhone|iPod/.test(userAgent) ? 'iphone' : isIPad ? 'ipad' : /Android/.test(userAgent) ? 'android' : 'other';
export const isApple = place === 'iphone' || place === 'ipad';

/** Started from the home screen, without a browser around it. */
export const isInstalled = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

const NAMED_APPS = /FBAN|FBAV|Instagram|WhatsApp|GSA\/|Line\/|LinkedInApp|Snapchat|Pinterest|TikTok|musical_ly/;
/** A browser inside of another app cannot put anything on the home screen. */
export const isInsideOtherApp = !isInstalled && (NAMED_APPS.test(userAgent) || (isApple && !/Safari\//.test(userAgent)) || /; wv\)/.test(userAgent));

interface State {
  prompt: InstallPrompt | undefined;
  /** Just now, while this page was open in the browser. */
  isDone: boolean;
}

let state: State = { prompt: undefined, isDone: false };
const listeners = new Set<() => void>();
function set(next: State): void {
  state = next;
  for (const listener of listeners) listener();
}

/** Called at the very start. The event comes once and early, long before anybody taps a button. */
export function watchForInstall(): void {
  window.addEventListener('beforeinstallprompt', (event) => {
    // Our own button takes the place of the banner.
    event.preventDefault();
    set({ prompt: event as InstallPrompt, isDone: false });
  });
  window.addEventListener('appinstalled', () => set({ prompt: undefined, isDone: true }));
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function useInstall() {
  const { prompt, isDone } = useSyncExternalStore(subscribe, () => state);
  return {
    isDone,
    /** Opens the dialog of the browser. Undefined if the browser has none. */
    install: prompt && (() => {
      // It works only once. If somebody says no, the browser may send a new one later.
      set({ prompt: undefined, isDone: false });
      void prompt.prompt().catch(() => {});
    }),
  };
}
