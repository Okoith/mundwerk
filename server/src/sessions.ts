import type { Database } from 'better-sqlite3';
import type { Request, Response } from 'express';
import { createToken, hashToken } from './tokens.ts';
import type { User } from './users.ts';

const COOKIE = 'mundwerk_session';
const DAY = 24 * 60 * 60 * 1000;
export const SESSION_LENGTH = 90 * DAY;

function readToken(req: Request): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [name, value] = part.trim().split('=');
    if (name === COOKIE && value) return value;
  }
  return undefined;
}

// Browsers accept "Secure" on http://localhost too, so development needs no exception.
const cookieOptions = { httpOnly: true, secure: true, sameSite: 'lax', path: '/' } as const;

export class Sessions {
  readonly #db: Database;
  readonly #now: () => number;

  constructor(db: Database, now: () => number) {
    this.#db = db;
    this.#now = now;
  }

  /** Returns the hash of the new session. */
  start(res: Response, userId: string): string {
    const now = this.#iso(0);
    this.#db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
    const token = createToken();
    const tokenHash = hashToken(token);
    this.#db
      .prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
      .run(tokenHash, userId, this.#iso(SESSION_LENGTH), now);
    // The old cookie may have been renewed or cleared earlier in this response.
    res.removeHeader('Set-Cookie');
    res.cookie(COOKIE, token, { ...cookieOptions, maxAge: SESSION_LENGTH });
    return tokenHash;
  }

  /** What belongs to this phone and not to the account hangs on it. */
  hashOf(req: Request): string {
    return hashToken(readToken(req) ?? '');
  }

  /** Finds the account behind a request and extends the session. */
  resume(req: Request, res: Response): User | undefined {
    const token = readToken(req);
    if (!token) return undefined;
    const tokenHash = hashToken(token);
    const row = this.#db
      .prepare<[string, string], User & { expires_at: string }>(
        `SELECT users.*, sessions.expires_at FROM sessions JOIN users ON users.id = sessions.user_id
         WHERE token_hash = ? AND expires_at > ? AND active = 1`,
      )
      .get(tokenHash, this.#iso(0));
    if (!row) return undefined;
    const { expires_at: expiresAt, ...user } = row;
    // Once a day is enough, there is no need to write on every request.
    if (Date.parse(expiresAt) - this.#now() < SESSION_LENGTH - DAY) {
      this.#db
        .prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?')
        .run(this.#iso(SESSION_LENGTH), tokenHash);
      res.cookie(COOKIE, token, { ...cookieOptions, maxAge: SESSION_LENGTH });
    }
    return user;
  }

  end(req: Request, res: Response): void {
    const token = readToken(req);
    if (token) this.#db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
    res.clearCookie(COOKIE, cookieOptions);
  }

  #iso(offset: number): string {
    return new Date(this.#now() + offset).toISOString();
  }
}
