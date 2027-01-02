import { randomUUID } from 'node:crypto';
import type { Database } from 'better-sqlite3';

/** Who is on which list. Everyone is on exactly one, from the moment the account is made. */

export interface Member {
  id: string;
  name: string;
}

/** An empty one. Whoever was on another list leaves it. */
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

/** Whoever has been on it the longest comes first. */
export const membersOf = (db: Database, listId: string): Member[] =>
  db.prepare<[string], Member>('SELECT id, name FROM shopping_members JOIN users ON id = user_id WHERE list_id = ? ORDER BY joined_at, name_key').all(listId);

/**
 * Whoever goes takes a copy along, the others keep the list. Entries keep their ids, so
 * that changes still waiting on a phone find them in the copy.
 */
export function leaveList(db: Database, userId: string, time: string): void {
  db.transaction(() => {
    const old = listOf(db, userId);
    if (membersOf(db, old).length < 2) return;
    // Nobody should join someone who is not there any more.
    db.prepare('DELETE FROM shopping_invites WHERE from_user_id = ?').run(userId);
    const own = startList(db, userId, time);
    copyLines(db, old, own);
  })();
}

/** What the other list has already stays as it is there, except that the larger number of portions counts. */
export function copyLines(db: Database, from: string, to: string): void {
  db.prepare(
    `INSERT INTO shopping_recipes (list_id, recipe_id, portions, added_by, created_at)
     SELECT ?, recipe_id, portions, added_by, created_at FROM shopping_recipes WHERE list_id = ?
     ON CONFLICT DO UPDATE SET portions = max(portions, excluded.portions)`,
  ).run(to, from);
  db.prepare(
    `INSERT OR IGNORE INTO shopping_items (list_id, id, text, added_by, created_at)
     SELECT ?, id, text, added_by, created_at FROM shopping_items WHERE list_id = ? ORDER BY rowid`,
  ).run(to, from);
  db.prepare('INSERT OR IGNORE INTO shopping_ticks (list_id, item_key, amounts, ticked_by) SELECT ?, item_key, amounts, ticked_by FROM shopping_ticks WHERE list_id = ?').run(to, from);
}

/** For a locked account: it leaves, and no invitation from or to it stays. */
export function lockOut(db: Database, userId: string, time: string): void {
  db.prepare('DELETE FROM shopping_invites WHERE ? IN (from_user_id, to_user_id)').run(userId);
  leaveList(db, userId, time);
}
