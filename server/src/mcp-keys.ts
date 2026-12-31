import { randomUUID } from 'node:crypto';
import type { Database } from 'better-sqlite3';
import { HttpError } from './errors.ts';
import { createToken, hashToken } from './tokens.ts';
import { type User, cleanName } from './users.ts';

const MAX_KEYS = 10;
const MINUTE = 60 * 1000;

export interface McpKey {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
}

/** Who a key belongs to. */
export interface KeyAccess {
  keyId: string;
  /** Never an admin, see "find". */
  user: User;
}

const SELECT = 'SELECT id, name, created_at AS createdAt, last_used_at AS lastUsedAt FROM mcp_keys';

/** Personal keys with which Claude acts for an account. They open /mcp and nothing else. */
export class McpKeys {
  readonly #db: Database;
  readonly #now: () => number;

  constructor(db: Database, now: () => number) {
    this.#db = db;
    this.#now = now;
  }

  list(user: User): McpKey[] {
    return this.#db.prepare<[string], McpKey>(`${SELECT} WHERE user_id = ? ORDER BY created_at DESC, id`).all(user.id);
  }

  /** The key itself is only known here and now. */
  create(user: User, input: unknown): { entry: McpKey; key: string } {
    const name = cleanName(input);
    if (this.list(user).length >= MAX_KEYS) {
      throw new HttpError(409, `Mehr als ${MAX_KEYS} Schlüssel gehen nicht. Widerrufe zuerst einen, den du nicht mehr brauchst.`);
    }
    const id = randomUUID();
    // The beginning makes a leaked key recognisable.
    const key = `mundwerk_${createToken()}`;
    this.#db
      .prepare('INSERT INTO mcp_keys (id, user_id, name, key_hash, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, user.id, name, hashToken(key), this.#iso());
    return { entry: this.#db.prepare<[string], McpKey>(`${SELECT} WHERE id = ?`).get(id)!, key };
  }

  revoke(user: User, id: string): void {
    const { changes } = this.#db.prepare('DELETE FROM mcp_keys WHERE id = ? AND user_id = ?').run(id, user.id);
    if (changes === 0) throw new HttpError(404, 'Diesen Schlüssel gibt es nicht mehr.');
  }

  /**
   * The account behind a key, as long as it may use the app. Without the admin right:
   * Claude only changes own recipes, and so every check in Recipes says the same.
   */
  find(key: string): KeyAccess | undefined {
    const row = this.#db
      .prepare<[string], User & { key_id: string; last_used_at: string | null }>(
        `SELECT users.*, mcp_keys.id AS key_id, last_used_at FROM mcp_keys JOIN users ON users.id = user_id
         WHERE key_hash = ? AND active = 1 AND must_change_password = 0`,
      )
      .get(hashToken(key));
    if (!row) return undefined;
    const { key_id: keyId, last_used_at: lastUsedAt, ...user } = row;
    // Once a minute is enough, there is no need to write on every request.
    if (!lastUsedAt || this.#now() - Date.parse(lastUsedAt) >= MINUTE) {
      this.#db.prepare('UPDATE mcp_keys SET last_used_at = ? WHERE id = ?').run(this.#iso(), keyId);
    }
    return { keyId, user: { ...user, is_admin: 0 } };
  }

  #iso(): string {
    return new Date(this.#now()).toISOString();
  }
}
