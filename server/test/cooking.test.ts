import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  type Cooking,
  type Timer,
  addMinute,
  countdown,
  isExpired,
  isOver,
  isRinging,
  leftOf,
  moreText,
  pauseTimer,
  resumeTimer,
  shortTime,
  sinceText,
  startTimer,
  takeMore,
  updateRecipe,
} from '../../shared/cooking.ts';
import { findDurations } from '../../shared/durations.ts';
import type { Recipe } from '../../shared/recipe.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const T = Date.UTC(2026, 0, 1);
const timerFor = (text: string, step = 0): Timer => startTimer(`timer ${step}`, step, findDurations(text)[0]!, T);
const recipe = (count: number) => ({ steps: Array.from({ length: count }, () => ({ text: 'Rühren.' })) }) as unknown as Recipe;
const cooking = (changes: Partial<Cooking> = {}): Cooking => ({ recipe: recipe(4), portions: 4, step: 0, timers: [], usedAt: T, isClosed: false, ...changes });

test('several timers run on their own', () => {
  const [eggs, dough] = [timerFor('5 Minuten kochen', 0), timerFor('1 Stunde ruhen lassen', 2)];
  assert.deepEqual([leftOf(eggs, T + MINUTE), leftOf(dough, T + MINUTE)], [4 * MINUTE, 59 * MINUTE]);
  const later = T + 6 * MINUTE;
  assert.deepEqual([isOver(eggs, later), isOver(dough, later)], [true, false]);
});

test('a timer knows after a restart what happened meanwhile', () => {
  const kept = JSON.parse(JSON.stringify(timerFor('10 Minuten'))) as Timer;
  assert.equal(leftOf(kept, T + 7 * MINUTE), 3 * MINUTE);
  assert.ok(isRinging(kept, T + 10 * MINUTE));
  assert.ok(isRinging(kept, T + 11 * MINUTE - 1));
  // The sound ends by itself, the display does not.
  assert.ok(!isRinging(kept, T + 11 * MINUTE));
  assert.ok(isOver(kept, T + 14 * MINUTE));
  assert.equal(sinceText(-leftOf(kept, T + 14 * MINUTE)), 'vor 4 Minuten');
});

test('a range takes the shorter time and then offers the rest, once', () => {
  const timer = timerFor('10 bis 15 Minuten backen');
  assert.equal(leftOf(timer, T), 10 * MINUTE);
  assert.equal(moreText(timer.more), 'Noch 5 Minuten');
  const now = T + 12 * MINUTE;
  const longer = takeMore(timer, now);
  assert.deepEqual([leftOf(longer, now), longer.more, isRinging(longer, now)], [5 * MINUTE, 0, false]);
  assert.equal(timerFor('3 Minuten').more, 0);
});

test('pause, one minute more, and on', () => {
  const paused = pauseTimer(timerFor('10 Minuten'), T + 4 * MINUTE);
  assert.equal(leftOf(paused, T + 3 * HOUR), 6 * MINUTE);
  assert.ok(!isOver(paused, T + 3 * HOUR));
  const longer = addMinute(paused, T + 3 * HOUR);
  assert.equal(leftOf(resumeTimer(longer, T + 3 * HOUR), T + 3 * HOUR + MINUTE), 6 * MINUTE);
  assert.equal(leftOf(addMinute(timerFor('10 Minuten'), T), T), 11 * MINUTE);
  // Over for a while, then the minute counts from now.
  assert.equal(leftOf(addMinute(timerFor('10 Minuten'), T + 30 * MINUTE), T + 30 * MINUTE), MINUTE);
  const over = timerFor('10 Minuten');
  assert.equal(pauseTimer(over, T + 11 * MINUTE), over);
});

test('the step is remembered for twelve hours, and as long as a timer needs', () => {
  assert.ok(!isExpired(cooking(), T + 12 * HOUR));
  assert.ok(isExpired(cooking(), T + 12 * HOUR + 1));
  const dough = cooking({ timers: [timerFor('24 Stunden gehen lassen')] });
  assert.ok(!isExpired(dough, T + 25 * HOUR));
  assert.ok(isExpired(dough, T + 37 * HOUR));
});

test('a recipe that got shorter leaves nobody behind its end', () => {
  const next = updateRecipe(cooking({ step: 3, timers: [timerFor('5 Minuten', 2)] }), recipe(2));
  assert.deepEqual([next.step, next.timers[0]!.step], [1, 1]);
});

test('times as text', () => {
  assert.deepEqual([countdown(0), countdown(1), countdown(65_000), countdown(HOUR + 5000), countdown(-5)], ['0:00', '0:01', '1:05', '1:00:05', '0:00']);
  assert.deepEqual([600, 5400, 45, 90].map(shortTime), ['10 Min.', '1 Std. 30 Min.', '45 Sek.', '1 Min. 30 Sek.']);
  assert.deepEqual([MINUTE, HOUR / 2, 2 * HOUR].map(moreText), ['Noch eine Minute', 'Noch 30 Minuten', 'Noch 2 Std.']);
  assert.deepEqual([0, MINUTE, 65 * MINUTE].map(sinceText), ['gerade eben', 'vor einer Minute', 'vor 1 Std. 5 Min.']);
});
