import { useSyncExternalStore } from 'react';
import {
  SHOPPING_LIMITS,
  type Shop,
  type ShoppingChange,
  type ShoppingLine,
  type ShoppingState,
  applyChanges,
  boughtOf,
  createShop,
  makeList,
} from '../../../shared/shopping.ts';
import { ApiError, request } from '../api.ts';
import { loadIngredientList } from '../ingredientList.ts';
import { forgetList, keepChange, keepState, readList } from './storage.ts';

/*
 * The shopping list of whoever is logged in. What someone does shows at once and is kept
 * on the phone, the server gets to know it as soon as it can be reached.
 */

interface View {
  /** Undefined until there is something to show. */
  state: ShoppingState | undefined;
  lines: ShoppingLine[] | undefined;
  open: number;
  /** Changes that have not reached the server. */
  pending: number;
  /** Why the last attempt failed. */
  error: string;
}

const NOTHING: View = { state: undefined, lines: undefined, open: 0, pending: 0, error: '' };

let userId: string | undefined;
let shop: Shop | undefined;
/** What the server said last. */
let latest: ShoppingState | undefined;
/** The same, as far as it is on the screen already. See "holdStill". */
let confirmed: ShoppingState | undefined;
let changes: ShoppingChange[] = [];
let view = NOTHING;
const listeners = new Set<() => void>();
const droppedListeners = new Set<(count: number) => void>();
const arrivalListeners = new Set<() => void>();

function show(error = view.error): void {
  const state = confirmed ?? (changes.length > 0 ? { recipes: [], items: [], ticks: {} } : undefined);
  const current = state && applyChanges(state, changes);
  const lines = current && shop && makeList(current, shop);
  view = { state: current, lines, open: lines?.filter(({ isDone }) => !isDone).length ?? 0, pending: changes.length, error };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const useShopping = (): View => useSyncExternalStore(subscribe, () => view);

/** Tells when the server had no room for something. */
export function onDropped(listener: (count: number) => void) {
  droppedListeners.add(listener);
  return () => void droppedListeners.delete(listener);
}

/** Right before something from the server changes what is on the screen. */
export function onArrival(listener: () => void) {
  arrivalListeners.add(listener);
  return () => void arrivalListeners.delete(listener);
}

/*
 * While a finger is on the list, nothing that others do may move it. It waits, and what
 * this person does still shows at once.
 */
let stillUntil = 0;
let stillTimer: ReturnType<typeof setTimeout> | undefined;

/** From now on for so many milliseconds. Zero ends it. */
export function holdStill(time: number): void {
  clearTimeout(stillTimer);
  stillUntil = Date.now() + time;
  if (time > 0) stillTimer = setTimeout(() => holdStill(0), time);
  else if (confirmed !== latest) showLatest('');
}

/** Scrolling goes on for a while after the finger has left. */
export function holdStillAtLeast(time: number): void {
  if (stillUntil - Date.now() < time) holdStill(time);
}

function showLatest(error: string): void {
  for (const listener of arrivalListeners) listener();
  confirmed = latest;
  show(error);
}

/** One request after the other, so that no old answer comes after a new one. */
let line: Promise<unknown> = Promise.resolve();
function inLine<T>(action: () => Promise<T>): Promise<T> {
  const next = line.then(action, action);
  line = next.catch(() => {});
  return next;
}

/** A phone without a database still has the list as long as the app is open. */
const quietly = (action: Promise<unknown>) => action.catch((error: unknown) => console.error('The shopping list cannot be kept on this phone.', error));

export async function openList(id: string): Promise<void> {
  if (userId !== id) {
    userId = id;
    latest = undefined;
    confirmed = undefined;
    changes = [];
    show('');
    const [kept] = await Promise.all([
      readList(id).catch(() => undefined),
      loadIngredientList().then(
        (list) => (shop ??= createShop(list)),
        () => {},
      ),
    ]);
    if (userId !== id) return;
    latest ??= kept?.state;
    confirmed ??= latest;
    changes = [...(kept?.changes ?? []), ...changes];
    show();
  }
  await synchronise();
}

/** Sends what is waiting and gets the latest state. Never throws, the next occasion tries again. */
export function synchronise(): Promise<void> {
  const own = userId;
  return inLine(async () => {
    if (!own || own !== userId) return;
    // The list of ingredients may have failed to load at the start.
    if (!shop) await loadIngredientList().then((list) => (shop = createShop(list)), () => {});
    try {
      await exchange(own);
    } catch (error) {
      if (own === userId) show((error as Error).message);
    }
  });
}

let isOnScreen = false;
/** Whoever is looking at the list gets no notification about it. */
export function setOnScreen(is: boolean): void {
  isOnScreen = is;
}

let isLooking = false;
/** For shared lists, every few seconds. In a slow network the next look waits for the last one. */
export async function lookAgain(): Promise<void> {
  if (isLooking) return;
  isLooking = true;
  await synchronise();
  isLooking = false;
}

async function exchange(own: string): Promise<void> {
  do {
    const sent = changes.slice(0, SHOPPING_LIMITS.changes);
    if (sent.length === 0) {
      const known = new URLSearchParams({ ...(latest?.version ? { version: latest.version } : {}), ...(isOnScreen && !document.hidden ? { open: '1' } : {}) });
      const state = await request<ShoppingState | undefined>('GET', `/shopping?${known}`);
      if (state) await accept(own, state);
      // Only to take an old error away. Everything else is as it was.
      else if (own === userId && view.error) show('');
    } else {
      const { state, dropped } = await request<{ state: ShoppingState; dropped: number }>('POST', '/shopping/changes', { changes: sent });
      await accept(own, state, { sent });
      if (dropped > 0) for (const listener of droppedListeners) listener(dropped);
    }
  } while (own === userId && changes.length > 0);
}

/** `sent` has arrived with it. `isAwaited`: somebody has tapped on something and waits for exactly this. */
async function accept(own: string, state: ShoppingState, { sent = [], isAwaited = false }: { sent?: ShoppingChange[]; isAwaited?: boolean } = {}): Promise<void> {
  if (own !== userId) return;
  const arrived = new Set(sent.map(({ id }) => id));
  latest = state;
  changes = changes.filter(({ id }) => !arrived.has(id));
  if (confirmed && !isAwaited && Date.now() < stillUntil) {
    confirmed = applyChanges(confirmed, sent);
    show('');
  } else showLatest('');
  await quietly(keepState(own, state, arrived));
}

function change(make: ShoppingChange): void {
  if (!userId) return;
  changes = [...changes, make];
  show();
  // First on the phone, then to the server. Otherwise it could be sent and kept in vain.
  void quietly(keepChange(userId, make)).then(() => (changes.length > 0 ? synchronise() : undefined));
}

export function toggle({ key, amounts, isDone }: ShoppingLine): void {
  change(isDone ? { id: crypto.randomUUID(), type: 'untick', key } : { id: crypto.randomUUID(), type: 'tick', key, amounts: boughtOf(amounts) });
}

/** Returns what is wrong with it, if anything. */
export function addItem(text: string): string {
  const clean = text.trim().replace(/\s+/g, ' ');
  if (!clean) return 'Schreib erst auf, was du brauchst.';
  if (clean.length > SHOPPING_LIMITS.itemLength) return `Das ist zu lang. Höchstens ${SHOPPING_LIMITS.itemLength} Zeichen gehen.`;
  if ((view.state?.items.length ?? 0) >= SHOPPING_LIMITS.items) return `Mehr als ${SHOPPING_LIMITS.items} eigene Einträge passen nicht. Lösch erst ein paar.`;
  change({ id: crypto.randomUUID(), type: 'add', item: { id: crypto.randomUUID(), text: clean } });
  return '';
}

export const removeItem = (itemId: string): void => change({ id: crypto.randomUUID(), type: 'remove', itemId });

/** What only works with a network. What was done before gets there before. */
function ask(method: string, path: string, body?: unknown): Promise<void> {
  const own = userId;
  return inLine(async () => {
    if (!own) return;
    if (changes.length > 0) await exchange(own);
    try {
      await accept(own, await request<ShoppingState>(method, `/shopping${path}`, body), { isAwaited: true });
    } catch (error) {
      // Somebody else was faster, and this phone does not know about it yet.
      if (error instanceof ApiError) void synchronise();
      throw error;
    }
  });
}

export const putRecipe = (id: string, portions: number) => ask('PUT', `/recipes/${id}`, { portions });
export const removeRecipe = (id: string) => ask('DELETE', `/recipes/${id}`);
export const clearList = () => ask('DELETE', '');

export const invite = (userId: string) => ask('POST', '/invites', { userId });
export const withdrawInvite = (id: string) => ask('DELETE', `/invites/${id}`);
export const acceptInvite = (id: string) => ask('POST', `/invites/${id}/accept`);
export const declineInvite = (id: string) => ask('POST', `/invites/${id}/decline`);
export const stopSharing = () => ask('POST', '/leave');

/** For logging out. Tries once more to send everything and says how much is left. */
export async function countUnsent(): Promise<number> {
  if (changes.length > 0) await synchronise();
  return changes.length;
}

export async function closeList(): Promise<void> {
  const own = userId;
  userId = undefined;
  latest = undefined;
  confirmed = undefined;
  changes = [];
  show('');
  // Whatever is still being written has to be done before.
  if (own) await inLine(() => quietly(forgetList(own)));
}

