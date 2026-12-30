import { randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { HttpError } from './errors.ts';

export const MIN_PASSWORD_LENGTH = 10;
// Long enough for any password manager.
export const MAX_PASSWORD_LENGTH = 200;

interface ScryptParameters {
  /** Cost as a power of two. */
  ln: number;
  r: number;
  p: number;
}

// First choice of the OWASP Password Storage Cheat Sheet for scrypt (read 2026-12-30).
// One calculation takes 128 MB, the container has 512 MB.
const CURRENT: ScryptParameters = { ln: 17, r: 8, p: 1 };
const KEY_LENGTH = 32;
const MAX_WAITING = 10;

let waiting = 0;
let queue: Promise<unknown> = Promise.resolve();

/** Runs one calculation at a time, a burst of logins would exceed the memory limit. */
function enqueue<T>(work: () => Promise<T>): Promise<T> {
  if (waiting >= MAX_WAITING) {
    throw new HttpError(503, 'Gerade ist viel los. Versuch es gleich noch einmal.', { retryAfter: 10 });
  }
  waiting += 1;
  const result = queue.then(work).finally(() => {
    waiting -= 1;
  });
  queue = result.catch(() => {});
  return result;
}

function derive(password: string, salt: Buffer, { ln, r, p }: ScryptParameters): Promise<Buffer> {
  const N = 2 ** ln;
  // Phones may type the same umlaut as one or as two characters.
  const input = password.normalize('NFKC');
  return enqueue(
    () =>
      new Promise((resolve, reject) => {
        scrypt(input, salt, KEY_LENGTH, { N, r, p, maxmem: 256 * N * r }, (error, key) =>
          error ? reject(error) : resolve(key),
        );
      }),
  );
}

function format({ ln, r, p }: ScryptParameters, salt: Buffer, key: Buffer): string {
  return `$scrypt$ln=${ln},r=${r},p=${p}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return format(CURRENT, salt, await derive(password, salt, CURRENT));
}

const HASH_PATTERN = /^\$scrypt\$ln=(\d+),r=(\d+),p=(\d+)\$([\w-]+)\$([\w-]+)$/;

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  const match = HASH_PATTERN.exec(hash);
  if (!match) throw new Error('Stored password hash has an unknown format');
  const [, ln, r, p, salt, key] = match as unknown as string[];
  const derived = await derive(password, Buffer.from(salt!, 'base64url'), {
    ln: Number(ln),
    r: Number(r),
    p: Number(p),
  });
  return timingSafeEqual(derived, Buffer.from(key!, 'base64url'));
}

/** Matches no password, but takes as long to check as a real one. */
export const UNKNOWN_USER_HASH = format(CURRENT, randomBytes(16), randomBytes(KEY_LENGTH));

// Lower case letters only, so nobody has to switch the phone keyboard. Without vowels
// there are no words, without l nothing that looks like a 1.
const START_LETTERS = 'bcdfghjkmnpqrstvwxz';

/** Three groups of four letters, about 51 bits. */
export function createStartPassword(): string {
  const letters = Array.from({ length: 12 }, () => START_LETTERS[randomInt(START_LETTERS.length)]);
  return letters.join('').replace(/(.{4})(?=.)/g, '$1-');
}
