import type { Duration } from './durations.ts';
import type { Recipe } from './recipe.ts';

/*
 * The state of the cooking mode. Everything is calculated from the moment a timer ends,
 * never counted, so that a locked phone or a restart of the app changes nothing.
 */

const HOUR = 60 * 60 * 1000;
const MINUTE = 60_000;
/** After this long nobody comes back to the same pot. */
export const COOKING_HOURS = 12;
export const RING_SECONDS = 60;

export interface Timer {
  id: string;
  /** Position of the step it belongs to. */
  step: number;
  /** As the step says it: "10 bis 15 Minuten" */
  text: string;
  /** The upper end of "10 bis 15 Minuten" is this much later. 0 if there is none, or if it was used. */
  more: number;
  /** When it is over, in ms. Empty while it is paused. */
  endsAt: number | null;
  /** What was left when it was paused, in ms. */
  left: number;
}

export interface Cooking {
  /** As it was at the start, so that nothing has to be loaded again. */
  recipe: Recipe;
  portions: number;
  step: number;
  timers: Timer[];
  usedAt: number;
  /** Closed on purpose. The step is still known, but nobody is reminded of it. */
  isClosed: boolean;
}

export const startTimer = (id: string, step: number, { text, seconds, maxSeconds }: Duration, now: number): Timer => ({
  id,
  step,
  text,
  more: (maxSeconds - seconds) * 1000,
  endsAt: now + seconds * 1000,
  left: 0,
});

/** In ms. Negative once it is over, then it says for how long. */
export const leftOf = ({ endsAt, left }: Timer, now: number): number => (endsAt === null ? left : endsAt - now);
export const isOver = (timer: Timer, now: number): boolean => timer.endsAt !== null && timer.endsAt <= now;
export const isRinging = (timer: Timer, now: number): boolean => isOver(timer, now) && now - timer.endsAt! < RING_SECONDS * 1000;

export const pauseTimer = (timer: Timer, now: number): Timer =>
  timer.endsAt === null || isOver(timer, now) ? timer : { ...timer, endsAt: null, left: timer.endsAt - now };

export const resumeTimer = (timer: Timer, now: number): Timer => (timer.endsAt === null ? { ...timer, endsAt: now + timer.left, left: 0 } : timer);

/** A timer that is over starts again from now, whatever it is that needs longer. */
function extend(timer: Timer, time: number, now: number): Timer {
  if (timer.endsAt === null) return { ...timer, left: timer.left + time };
  return { ...timer, endsAt: Math.max(timer.endsAt, now) + time };
}

export const addMinute = (timer: Timer, now: number): Timer => extend(timer, MINUTE, now);
/** "Noch 5 Minuten" after the 10 of "10 bis 15 Minuten". */
export const takeMore = (timer: Timer, now: number): Timer => ({ ...extend(timer, timer.more, now), more: 0 });

/** Dough may rest for a day. As long as a timer runs, it is not over. */
export function isExpired({ usedAt, timers }: Cooking, now: number): boolean {
  const last = Math.max(usedAt, ...timers.map(({ endsAt }) => endsAt ?? 0));
  return now - last > COOKING_HOURS * HOUR;
}

/** The recipe was changed meanwhile, and may have fewer steps now. */
export function updateRecipe(cooking: Cooking, recipe: Recipe): Cooking {
  const last = Math.max(recipe.steps.length - 1, 0);
  return {
    ...cooking,
    recipe,
    step: Math.min(cooking.step, last),
    timers: cooking.timers.map((timer) => ({ ...timer, step: Math.min(timer.step, last) })),
  };
}

const two = (value: number) => String(value).padStart(2, '0');

/** "7:05" or "1:07:05". Rounded up, so that it says 0:00 only when it is over. */
export function countdown(milliseconds: number): string {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
  const [hours, minutes, rest] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  return hours > 0 ? `${hours}:${two(minutes)}:${two(rest)}` : `${minutes}:${two(rest)}`;
}

/** Short for a button: "10 Min.", "1 Std. 30 Min.", "45 Sek." */
export function shortTime(seconds: number): string {
  const parts = [
    [Math.floor(seconds / 3600), 'Std.'],
    [Math.floor(seconds / 60) % 60, 'Min.'],
    [seconds % 60, 'Sek.'],
  ] as const;
  return parts.flatMap(([value, unit]) => (value > 0 ? [`${value} ${unit}`] : [])).join(' ');
}

/** "Noch 5 Minuten" */
export function moreText(milliseconds: number): string {
  const minutes = milliseconds / MINUTE;
  if (minutes === 1) return 'Noch eine Minute';
  if (minutes < 60 && Number.isInteger(minutes)) return `Noch ${minutes} Minuten`;
  return `Noch ${shortTime(milliseconds / 1000)}`;
}

/** "gerade eben", "vor 4 Minuten", "vor 1 Std. 5 Min." */
export function sinceText(milliseconds: number): string {
  const minutes = Math.floor(milliseconds / MINUTE);
  if (minutes < 1) return 'gerade eben';
  if (minutes === 1) return 'vor einer Minute';
  return minutes < 60 ? `vor ${minutes} Minuten` : `vor ${shortTime(minutes * 60)}`;
}
