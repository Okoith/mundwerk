import { randomUUID } from 'node:crypto';
import type { Database } from 'better-sqlite3';

/** Who is on which list. Everyone is on exactly one, from the moment the account is made. */

export function startList(db: Database, userId: string, time: string): string {
  const id = randomUUID();
  db.prepare('INSERT INTO shopping_lists (id, created_at) VALUES (?, ?)').run(id, time);
  db.prepare('INSERT INTO shopping_members (user_id, list_id, joined_at) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET list_id = excluded.list_id, joined_at = excluded.joined_at').run(
    userId,
    id,
    time,
  );
  return id;
}

export const listOf = (db: Database, userId: string): string =>
  db.prepare<[string], string>('SELECT list_id FROM shopping_members WHERE user_id = ?').pluck().get(userId)!;
