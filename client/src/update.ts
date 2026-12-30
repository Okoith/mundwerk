import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';

// A new version waits until the app has been closed everywhere, see vite.config.ts. A plain
// reload would therefore bring back the old one. This module activates the new version on
// request, and only on request: a reload in the middle of typing is never acceptable.

const SEARCH_LIMIT = 20_000;
/** Downloading the app over a bad mobile connection takes a while. */
const LOAD_LIMIT = 60_000;
const RESTART_LIMIT = 10_000;
const HOUR = 60 * 60 * 1000;

export type UpdateStep = 'idle' | 'searching' | 'loading' | 'restarting' | 'current' | 'offline' | 'slow' | 'failed';

interface UpdateState {
  /** A new version is ready and only needs a restart. */
  available: boolean;
  step: UpdateStep;
}

class TimeoutError extends Error {}

let state: UpdateState = { available: false, step: 'idle' };
const listeners = new Set<() => void>();

function set(part: Partial<UpdateState>) {
  state = { ...state, ...part };
  for (const listener of listeners) listener();
}

const isBusy = ({ step }: UpdateState) => step === 'searching' || step === 'loading' || step === 'restarting';

// The dev server has no service worker.
const workers = import.meta.env.DEV ? undefined : navigator.serviceWorker;

const register = () => workers!.register('/sw.js');

let lastSearch = Date.now();

/** Called once at the start. The browser itself looks for a new version then. */
export function watchForUpdates(): void {
  if (!workers) return;
  register()
    .then((registration) => {
      const check = () => {
        // On the very first visit nothing is replaced, so there is nothing to announce.
        if (!registration.waiting || !registration.active) return;
        // Arrived after all, although it had taken too long.
        set({ available: true, step: state.step === 'slow' ? 'idle' : state.step });
      };
      const follow = () => registration.installing?.addEventListener('statechange', check);
      registration.addEventListener('updatefound', follow);
      follow();
      check();

      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible' || Date.now() - lastSearch < HOUR || isBusy(state)) return;
        lastSearch = Date.now();
        // Nobody asked for this, so nobody needs to hear that it failed.
        registration.update().catch(() => {});
      });
    })
    // The app works without it, just not offline.
    .catch(() => {});

  // Another window has activated the new version. This one still shows the old one.
  if (workers.controller) workers.addEventListener('controllerchange', () => set({ available: true }));
}

function within<T>(limit: number, promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError()), limit);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function reaches(worker: ServiceWorker, states: ServiceWorkerState[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const check = () => {
      if (states.includes(worker.state)) resolve();
      // The download failed, or an even newer version took its place.
      else if (worker.state === 'redundant') reject(new Error('The new version could not be installed'));
    };
    worker.addEventListener('statechange', check);
    check();
  });
}

/** Asks the server and downloads a new version, if there is one. */
async function search(registration: ServiceWorkerRegistration): Promise<void> {
  // While one is being installed, the browser would let a second search wait for it.
  if (!registration.installing) {
    set({ step: 'searching' });
    lastSearch = Date.now();
    await within(SEARCH_LIMIT, registration.update());
  }
  if (registration.installing) {
    set({ step: 'loading' });
    await within(LOAD_LIMIT, reaches(registration.installing, ['installed', 'activating', 'activated']));
  }
}

/** The browser reports every kind of failure the same way, so the connection is tested. */
async function explain(reason: unknown): Promise<UpdateStep> {
  if (!navigator.onLine) return 'offline';
  try {
    const { ok } = await fetch('/api/health', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    if (!ok) return 'failed';
  } catch {
    return 'offline';
  }
  return reason instanceof TimeoutError ? 'slow' : 'failed';
}

async function run(isWanted: () => boolean): Promise<void> {
  if (isBusy(state)) return;
  set({ step: 'searching' });
  try {
    if (!workers) {
      location.reload();
      return;
    }
    const registration = await within(SEARCH_LIMIT, register());
    // A version that is already here can be started without a network.
    if (!state.available) await search(registration);
    const { waiting } = registration;
    if (!waiting && !state.available) {
      set({ step: 'current' });
      return;
    }
    set({ available: true });
    // Whoever went on to do something else decides later, on the start page.
    if (!isWanted()) {
      set({ step: 'idle' });
      return;
    }
    set({ step: 'restarting' });
    if (waiting) {
      waiting.postMessage({ type: 'SKIP_WAITING' });
      await within(RESTART_LIMIT, reaches(waiting, ['activated']));
    }
    if (isWanted()) location.reload();
    else set({ step: 'idle' });
  } catch (reason) {
    set({ step: await explain(reason) });
  }
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function useUpdate() {
  const { available, step } = useSyncExternalStore(subscribe, () => state);
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
      // The result of an old search would only confuse on the next visit.
      if (!isBusy(state)) set({ step: 'idle' });
    };
  }, []);
  const start = useCallback(() => void run(() => here.current), []);
  return { available, step, busy: isBusy({ available, step }), start };
}
