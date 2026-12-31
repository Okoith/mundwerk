import { useSyncExternalStore } from 'react';
import { type Cooking, type Timer, isExpired, isOver, isRinging } from '../../../shared/cooking.ts';
import { reportTimers } from '../push/timers.ts';
import { forgetCookingPhotos } from './photos.ts';
import { ring } from './sound.ts';

/*
 * What is being cooked right now, one recipe per account. It lives outside of the pages,
 * so that the timers go on and ring wherever in the app someone is.
 */

interface View {
  cooking: Cooking | undefined;
  now: number;
}

const TICK = 250;
let userId: string | undefined;
let view: View = { cooking: undefined, now: Date.now() };
let ticker: ReturnType<typeof setInterval> | undefined;
const listeners = new Set<() => void>();

const keyOf = (id: string) => `mundwerk:kochen:${id}`;

function read(id: string): Cooking | undefined {
  try {
    const kept = JSON.parse(localStorage.getItem(keyOf(id)) ?? 'null') as Cooking | null;
    return kept?.recipe?.steps && Array.isArray(kept.timers) ? kept : undefined;
  } catch {
    return undefined;
  }
}

function keep(cooking: Cooking | undefined): void {
  if (!userId) return;
  try {
    if (cooking) localStorage.setItem(keyOf(userId), JSON.stringify(cooking));
    else localStorage.removeItem(keyOf(userId));
  } catch {
    // Works until the app is closed.
  }
}

function show(cooking: Cooking | undefined, now = Date.now()): void {
  view = { cooking, now };
  const timers = cooking?.timers ?? [];
  ring(timers.some((timer) => isRinging(timer, now)));
  const isTicking = timers.some(({ endsAt }) => endsAt !== null);
  if (isTicking && !ticker) ticker = setInterval(tick, TICK);
  if (!isTicking) {
    clearInterval(ticker);
    ticker = undefined;
  }
  for (const listener of listeners) listener();
  reportTimers(cooking);
}

function tick(): void {
  show(view.cooking);
}

// A phone that was locked shows the right time at once. One that is being locked leaves
// the timers to the server.
document.addEventListener('visibilitychange', () => {
  if (view.cooking) tick();
});

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const useCooking = (): View => useSyncExternalStore(subscribe, () => view);

/** Shows what this account was cooking last, unless that was long ago. */
export function openCooking(id: string): void {
  if (userId === id) return;
  userId = id;
  const kept = read(id);
  const isGone = kept && isExpired(kept, Date.now());
  if (isGone) keep(undefined);
  if (isGone || !kept) void forgetCookingPhotos();
  show(isGone ? undefined : kept);
}

export function setCooking(cooking: Cooking | undefined): void {
  const next = cooking && { ...cooking, usedAt: Date.now() };
  keep(next);
  if (!next) void forgetCookingPhotos();
  show(next);
}

export const changeCooking = (change: Partial<Cooking>): void => {
  if (view.cooking) setCooking({ ...view.cooking, ...change });
};

export function changeTimer(id: string, change: (timer: Timer, now: number) => Timer | undefined): void {
  const now = Date.now();
  changeCooking({ timers: view.cooking?.timers.flatMap((timer) => (timer.id === id ? (change(timer, now) ?? []) : timer)) ?? [] });
}

/** Whoever logs out leaves nothing behind on this phone. */
export function closeCooking(): void {
  setCooking(undefined);
  userId = undefined;
}

export const overTimers = ({ cooking, now }: View): Timer[] => cooking?.timers.filter((timer) => isOver(timer, now)) ?? [];

export const cookingPath = ({ recipe }: Cooking) => `/rezepte/${recipe.id}/kochen`;
