/** What a phone shows. Also read by client/public/push-worker.js. */
export interface PushMessage {
  title: string;
  body: string;
  /** What opens when it is tapped. */
  path: string;
  /** A second one with the same tag takes the place of the first. */
  tag: string;
}

export interface PushWishes {
  timers: boolean;
  recipes: boolean;
}

export interface PushState {
  publicKey: string;
  /** Empty if this phone does not get any. */
  device: PushWishes | null;
}

/** A running timer as the phone reports it. */
export interface PushTimer {
  id: string;
  recipeId: string;
  title: string;
  /** Position of the step. */
  step: number;
  /** "10 Minuten", as the step says it. */
  text: string;
  /** In ms. Not the time it ends, because the clock of the phone may be wrong. */
  left: number;
}

export const PUSH_LIMITS = { timers: 20, text: 100, left: 48 * 60 * 60 * 1000 };
