import { type Cooking, type Timer, leftOf } from '../../../shared/cooking.ts';
import { PUSH_LIMITS, type PushTimer } from '../../../shared/push.ts';
import { onPushChange, pushWishes } from './device.ts';

/*
 * Tells the server which timers it should report on a locked phone. While the app can be
 * seen it rings itself, so it takes a timer back shortly before the end. If that does not
 * get through, both come. That is better than neither.
 */

const SHORTLY = 10_000;
const AGAIN = 5000;
/** What was over long before nobody needs to hear about. */
const JUST_OVER = 60_000;

let cooking: Cooking | undefined;
/** What the server knows, as far as this phone can tell. */
let told = '';
let lastOrder = 0;
let retry: ReturnType<typeof setTimeout> | undefined;
/** Has rung in front of someone. Hiding the app after that must not report it once more. */
const seen = new Set<string>();

const endOf = ({ id, endsAt }: Timer) => `${id} ${endsAt}`;

function wantedTimers(now: number): Timer[] {
  if (!cooking || !pushWishes()?.timers) return [];
  return cooking.timers
    .filter((timer) => {
      if (timer.endsAt === null || seen.has(endOf(timer))) return false;
      const left = leftOf(timer, now);
      if (!document.hidden && left <= SHORTLY) return false;
      return left > -JUST_OVER && left <= PUSH_LIMITS.left;
    })
    .sort((one, other) => one.endsAt! - other.endsAt!)
    .slice(0, PUSH_LIMITS.timers);
}

/** Called on every change and, while a timer runs, several times per second. */
export function reportTimers(next: Cooking | undefined): void {
  cooking = next;
  const now = Date.now();
  if (!document.hidden) {
    for (const timer of cooking?.timers ?? []) if (timer.endsAt !== null && timer.endsAt <= now) seen.add(endOf(timer));
  }
  const timers = wantedTimers(now);
  const state = timers.map(endOf).join();
  if (state !== told) void send(timers, state, now);
}

async function send(timers: Timer[], state: string, now: number): Promise<void> {
  clearTimeout(retry);
  told = state;
  const { recipe } = cooking ?? {};
  // Always growing, so that the server can tell which of two requests is the newer one.
  lastOrder = Math.max(lastOrder + 1, now);
  const order = lastOrder;
  const body = {
    order,
    timers: timers.map(
      (timer): PushTimer => ({
        id: timer.id,
        recipeId: recipe!.id,
        title: recipe!.title,
        step: timer.step,
        text: timer.text.slice(0, PUSH_LIMITS.text),
        left: Math.max(0, leftOf(timer, now)),
      }),
    ),
  };
  try {
    const { status } = await fetch('/api/push/timers', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      // Goes through even if the phone is locked in this moment.
      keepalive: true,
      signal: AbortSignal.timeout(AGAIN * 2),
    });
    if (status < 500) return;
  } catch {
    // No network.
  }
  if (order !== lastOrder) return;
  retry = setTimeout(() => {
    told = '?';
    reportTimers(cooking);
  }, AGAIN);
}

onPushChange(() => {
  // Nobody knows what the server still has from before the app was opened.
  told = pushWishes()?.timers ? '?' : '';
  reportTimers(cooking);
});
