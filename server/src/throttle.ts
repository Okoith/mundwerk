import { isIPv6 } from 'node:net';
import { HttpError } from './errors.ts';

const WINDOW = 15 * 60 * 1000;
const PER_ADDRESS = 20;
const PER_ACCOUNT_AND_ADDRESS = 5;
// An account that fails this often is under attack from many addresses. Each of them
// then gets fewer tries, but never none: that would lock out the owner as well.
const ATTACK_THRESHOLD = 30;
const DURING_ATTACK = 2;

/** One IPv6 customer owns at least a /64 and can change address within it at will. */
export function addressKey(ip: string): string {
  const address = ip.replace(/^::ffff:(?=\d+\.)/i, '');
  if (!isIPv6(address)) return address;
  const [head = '', tail] = address.split('%')[0]!.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const zeros = tail === undefined ? 0 : 8 - left.length - right.length;
  const groups = [...left, ...Array<string>(Math.max(zeros, 0)).fill('0'), ...right];
  return groups
    .slice(0, 4)
    .map((group) => parseInt(group, 16).toString(16))
    .join(':');
}

/**
 * Slows down password guessing. Lives in memory: there is one process, and a restart
 * that forgets a few failed attempts does no harm.
 */
export class LoginThrottle {
  readonly #attempts = new Map<string, number[]>();
  readonly #now: () => number;
  #lastCleanup = 0;

  constructor(now: () => number) {
    this.#now = now;
  }

  /**
   * Counts an attempt before the password is checked, so that parallel attempts cannot
   * slip through. Runs the check and takes the attempt back if the password was right.
   */
  async guard(accountKey: string, ip: string, checkPassword: () => Promise<boolean>): Promise<boolean> {
    this.#cleanUp();
    const address = addressKey(ip);
    const keys = {
      address: `address ${address}`,
      account: `account ${accountKey}`,
      pair: `pair ${address} ${accountKey}`,
    };
    const underAttack = this.#recent(keys.account).length >= ATTACK_THRESHOLD;
    this.#check(keys.address, PER_ADDRESS);
    this.#check(keys.pair, underAttack ? DURING_ATTACK : PER_ACCOUNT_AND_ADDRESS);

    const time = this.#now();
    for (const key of Object.values(keys)) this.#attempts.set(key, [...this.#recent(key), time]);

    const takeBack = () => {
      for (const key of Object.values(keys)) {
        const times = this.#attempts.get(key) ?? [];
        const index = times.lastIndexOf(time);
        if (index >= 0) times.splice(index, 1);
      }
    };
    try {
      if (!(await checkPassword())) return false;
    } catch (error) {
      // The server was too busy to check, that is not a wrong password.
      takeBack();
      throw error;
    }
    takeBack();
    // Earlier failures of the address stay. Otherwise logging in to an own account in
    // between would buy unlimited attempts on others.
    this.#attempts.delete(keys.pair);
    return true;
  }

  #recent(key: string): number[] {
    const start = this.#now() - WINDOW;
    return (this.#attempts.get(key) ?? []).filter((time) => time > start);
  }

  #check(key: string, limit: number): void {
    const times = this.#recent(key);
    if (times.length < limit) return;
    // Refused attempts are not counted, so the wait always ends.
    const wait = times.at(-limit)! + WINDOW - this.#now();
    const minutes = Math.ceil(wait / 60_000);
    throw new HttpError(
      429,
      `Das waren zu viele Versuche. Warte ${minutes === 1 ? 'eine Minute' : `${minutes} Minuten`} und probier es dann noch einmal.`,
      { code: 'throttled', retryAfter: Math.ceil(wait / 1000) },
    );
  }

  #cleanUp(): void {
    if (this.#now() - this.#lastCleanup < 60_000) return;
    this.#lastCleanup = this.#now();
    for (const key of this.#attempts.keys()) {
      if (this.#recent(key).length === 0) this.#attempts.delete(key);
    }
  }
}

/** Allows so many hits per key within a sliding window. */
export class RateLimit {
  readonly #hits = new Map<string, number[]>();
  readonly #limit: number;
  readonly #window: number;
  readonly #now: () => number;
  #lastCleanup = 0;

  constructor(limit: number, window: number, now: () => number) {
    this.#limit = limit;
    this.#window = window;
    this.#now = now;
  }

  /** Counts a hit. Throws if there were too many, those are not counted. */
  hit(key: string): void {
    this.#cleanUp();
    const times = this.#recent(key);
    if (times.length >= this.#limit) {
      const retryAfter = Math.ceil((times[0]! + this.#window - this.#now()) / 1000);
      throw new HttpError(429, `Das waren zu viele Anfragen. Warte ${retryAfter} Sekunden und versuch es dann noch einmal.`, {
        code: 'throttled',
        retryAfter,
      });
    }
    this.#hits.set(key, [...times, this.#now()]);
  }

  #recent(key: string): number[] {
    const start = this.#now() - this.#window;
    return (this.#hits.get(key) ?? []).filter((time) => time > start);
  }

  #cleanUp(): void {
    if (this.#now() - this.#lastCleanup < this.#window) return;
    this.#lastCleanup = this.#now();
    for (const key of this.#hits.keys()) {
      if (this.#recent(key).length === 0) this.#hits.delete(key);
    }
  }
}
