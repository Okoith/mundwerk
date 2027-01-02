import { randomUUID } from 'node:crypto';
import type { Database } from 'better-sqlite3';
import { textKey } from '../../shared/recipe.ts';
import { HttpError } from './errors.ts';
import { SearchIndex } from './search.ts';
import { lockOut, startList } from './shopping-members.ts';

export interface User {
  id: string;
  name: string;
  password_hash: string;
  is_admin: number;
  must_change_password: number;
  active: number;
  created_at: string;
}

const MAX_NAME_LENGTH = 40;

export function cleanName(input: unknown): string {
  const name = typeof input === 'string' ? input.normalize('NFC').trim().replace(/\s+/g, ' ') : '';
  if (!name) throw new HttpError(400, 'Der Name fehlt noch.');
  if (name.length > MAX_NAME_LENGTH) {
    throw new HttpError(400, `Der Name ist zu lang. Höchstens ${MAX_NAME_LENGTH} Zeichen gehen.`);
  }
  if (/\p{C}/u.test(name)) throw new HttpError(400, 'Der Name enthält ein Zeichen, das hier nicht geht.');
  return name;
}

/** Reads and changes accounts. Who may do that is decided in the routes. */
export class Users {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  list(): User[] {
    const collator = new Intl.Collator('de');
    return this.#db
      .prepare<[], User>('SELECT * FROM users')
      .all()
      .sort((a, b) => collator.compare(a.name, b.name));
  }

  byId(id: string): User | undefined {
    return this.#db.prepare<[string], User>('SELECT * FROM users WHERE id = ?').get(id);
  }

  byName(name: string): User | undefined {
    return this.#db.prepare<[string], User>('SELECT * FROM users WHERE name_key = ?').get(textKey(name));
  }

  /** Throws if someone else already has this name. */
  requireFreeName(name: string, ownId?: string): void {
    const existing = this.byName(name);
    if (existing && existing.id !== ownId) {
      throw new HttpError(409, `${existing.name} gibt es schon. Nimm einen anderen Namen.`);
    }
  }

  create(name: string, startPasswordHash: string, isAdmin: boolean): User {
    this.requireFreeName(name);
    const id = randomUUID();
    const time = new Date().toISOString();
    this.#db.transaction(() => {
      this.#db
        .prepare(
          `INSERT INTO users (id, name, name_key, password_hash, is_admin, must_change_password, active, created_at)
           VALUES (?, ?, ?, ?, ?, 1, 1, ?)`,
        )
        .run(id, name, textKey(name), startPasswordHash, isAdmin ? 1 : 0, time);
      startList(this.#db, id, time);
    })();
    return this.byId(id)!;
  }

  rename(id: string, name: string): void {
    this.requireFreeName(name, id);
    this.#db.transaction(() => {
      this.#db.prepare('UPDATE users SET name = ?, name_key = ? WHERE id = ?').run(name, textKey(name), id);
      new SearchIndex(this.#db).updateAuthor(id);
    })();
  }

  setAdmin(id: string, isAdmin: boolean): void {
    this.#db.prepare('UPDATE users SET is_admin = ? WHERE id = ?').run(isAdmin ? 1 : 0, id);
  }

  /** Locking ends all sessions at once, and the shopping list is no longer shared. */
  setActive(id: string, active: boolean): void {
    this.#db.transaction(() => {
      this.#db.prepare('UPDATE users SET active = ? WHERE id = ?').run(active ? 1 : 0, id);
      if (active) return;
      this.#endSessions(id);
      lockOut(this.#db, id, new Date().toISOString());
    })();
  }

  /**
   * Every new password ends all sessions at once, except for the one that was just made for it. A start password also revokes the keys
   * for Claude: it is set when an account got lost or fell into the wrong hands.
   */
  setPassword(id: string, hash: string, { isStartPassword, keptSession }: { isStartPassword: boolean; keptSession?: string }): void {
    this.#db.transaction(() => {
      this.#db
        .prepare('UPDATE users SET password_hash = ?, must_change_password = ? WHERE id = ?')
        .run(hash, isStartPassword ? 1 : 0, id);
      if (isStartPassword) this.#db.prepare('DELETE FROM mcp_keys WHERE user_id = ?').run(id);
      this.#endSessions(id, keptSession);
    })();
  }

  #endSessions(id: string, except = ''): void {
    this.#db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?').run(id, except);
  }
}
