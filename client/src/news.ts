import { UPDATES } from '../../shared/news.ts';
import { recall } from './session.tsx';

/*
 * Which update each account has read about, on this device only. Without a place to keep
 * it nobody can tell old from new, and then there is no dot.
 */

const NEWEST = UPDATES[0]!.version;
/** Somebody who was here before there was this page. */
const NOTHING_YET = '0';

const keyOf = (userId: string) => `mundwerk:neuigkeiten:${userId}`;
/** Counts as long as the app is open, also where nothing can be kept. */
const seen = new Map<string, string>();

function keep(userId: string, version: string): void {
  seen.set(userId, version);
  try {
    localStorage.setItem(keyOf(userId), version);
  } catch {
    // Then it counts until the app is closed.
  }
}

function read(userId: string): string | null {
  try {
    return localStorage.getItem(keyOf(userId)) ?? seen.get(userId) ?? null;
  } catch {
    return seen.get(userId) ?? null;
  }
}

// Versions before 2.5.1 kept who is logged in, but nothing about news. This has to be read
// right at the start, before this version writes down the same for somebody new.
const before = recall()?.id;
if (before && read(before) === null) keep(before, NOTHING_YET);

/** Once for everyone who uses the app. For a new person on this device nothing is news. */
export function openNews(userId: string): void {
  if (read(userId) === null) keep(userId, NEWEST);
}

export const hasNews = (userId: string): boolean => (read(userId) ?? NEWEST) !== NEWEST;

export const markNewsRead = (userId: string): void => keep(userId, NEWEST);
