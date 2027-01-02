import { createHash, randomUUID } from 'node:crypto';
import type { Database } from 'better-sqlite3';
import { isUnit } from '../../shared/amounts.ts';
import { LIMITS } from '../../shared/recipe.ts';
import { type Bought, type Person, SHOPPING_LIMITS, type Shop, type ShoppingChange, type ShoppingItem, type ShoppingRecipe, type ShoppingState, boughtOf, makeList, nameList } from '../../shared/shopping.ts';
import { HttpError } from './errors.ts';
import type { Recipes } from './recipes.ts';
import { copyLines, leaveList, listOf, membersOf } from './shopping-members.ts';
import type { User } from './users.ts';

const ID = /^[\w-]{8,64}$/;
/** A phone that was off for longer sends its changes only once anyway. */
const REMEMBERED = 60 * 24 * 60 * 60 * 1000;
const INVITED = 14 * 24 * 60 * 60 * 1000;
/** Nobody is told after every single line. */
const NEWS_AFTER_LAST = 2 * 60 * 1000;
const NEWS_AFTER_FIRST = 10 * 60 * 1000;
/** A phone with the list on its screen asks every five seconds. One of them may get lost. */
const ON_SCREEN = 12 * 1000;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isId = (value: unknown): value is string => typeof value === 'string' && ID.test(value);
const isKey = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= SHOPPING_LIMITS.key;
const isBought = (value: unknown): value is Bought =>
  isObject(value) && Object.entries(value).every(([unit, amount]) => isUnit(unit) && typeof amount === 'number' && Number.isFinite(amount) && amount >= 0);

/** For looking at a list without being anyone in particular. */
const NOBODY = { id: '', name: '' } as User;

/** What has to be told to one person. */
export interface ListNews {
  userId: string;
  listId: string;
  entries: { author: string; texts: string[] }[];
}

interface Listeners {
  /** Within the same transaction, so that neither is there without the other. */
  onInvite(invite: { id: string; toUserId: string; from: string }): void;
  /** Afterwards: there is something to tell. */
  onNews(): void;
}

const gone = () => new HttpError(404, 'Diese Einladung gilt nicht mehr. Frag nach einer neuen.');

const merged = (a: Bought, b: Bought, join: (x: number, y: number) => number): Bought => {
  const all: Bought = { ...a };
  for (const unit of Object.keys(b) as (keyof Bought)[]) all[unit] = Number(join(all[unit] ?? 0, b[unit]!).toFixed(6));
  return all;
};

/** Undefined if it makes no sense. */
function readChange(value: unknown): ShoppingChange | undefined {
  if (!isObject(value) || !isId(value.id)) return undefined;
  const { id, type, key, amounts, item, itemId } = value;
  if (type === 'tick' && isKey(key) && isBought(amounts)) return { id, type, key, amounts };
  if (type === 'untick' && isKey(key)) return { id, type, key };
  if (type === 'remove' && isId(itemId)) return { id, type, itemId };
  if (type === 'add' && isObject(item) && isId(item.id) && typeof item.text === 'string') {
    const text = item.text.trim().replace(/\s+/g, ' ');
    if (text && text.length <= SHOPPING_LIMITS.itemLength) return { id, type, item: { id: item.id, text } };
  }
  return undefined;
}

/**
 * The shopping lists. Nobody ever names one: it is always the one the person is on at that
 * moment, and every statement names it.
 */
export class ShoppingLists {
  readonly #db: Database;
  readonly #recipes: Recipes;
  readonly #shop: Shop;
  readonly #now: () => number;
  readonly #listeners: Listeners;
  /** When a phone of somebody has looked at the list last. */
  readonly #lastSeen = new Map<string, number>();
  readonly #startedAt: number;

  constructor(db: Database, recipes: Recipes, shop: Shop, now: () => number, listeners: Listeners) {
    this.#db = db;
    this.#recipes = recipes;
    this.#shop = shop;
    this.#now = now;
    this.#listeners = listeners;
    this.#startedAt = now();
  }

  /** The list is on the screen of this person right now. */
  see(user: User): void {
    this.#lastSeen.set(user.id, this.#now());
  }

  /** Undefined if nothing is different from the version the phone has. */
  getIfChanged(version: unknown, user: User): ShoppingState | undefined {
    const state = this.get(user);
    return state.version === version ? undefined : state;
  }

  get(user: User): ShoppingState {
    return this.#db.transaction(() => {
      const listId = listOf(this.#db, user.id);
      const state = this.#read(listId, user);
      // Otherwise the line would be ticked already when it comes back next week.
      const keys = new Set(makeList(state, this.#shop).map(({ key }) => key));
      const forget = this.#db.prepare('DELETE FROM shopping_ticks WHERE list_id = ? AND item_key = ?');
      for (const key of Object.keys(state.ticks)) {
        if (keys.has(key)) continue;
        forget.run(listId, key);
        delete state.ticks[key];
        delete state.tickedBy![key];
      }
      // Of everything the phone shows: recipes, names and invitations change it as well.
      return { ...state, version: createHash('sha256').update(JSON.stringify(state)).digest('base64url').slice(0, 22) };
    })();
  }

  setRecipe(id: string, portions: unknown, user: User): void {
    if (!Number.isInteger(portions) || (portions as number) < 1 || (portions as number) > LIMITS.portions) {
      throw new HttpError(400, `Wähl zwischen 1 und ${LIMITS.portions} Portionen.`);
    }
    this.#db.transaction(() => {
      // Refuses what is gone or in the trash.
      this.#recipes.get(id, user);
      const listId = listOf(this.#db, user.id);
      const others = this.#db.prepare<[string, string], number>('SELECT count(*) FROM shopping_recipes WHERE list_id = ? AND recipe_id <> ?').pluck().get(listId, id)!;
      if (others >= SHOPPING_LIMITS.recipes) throw new HttpError(409, `Mehr als ${SHOPPING_LIMITS.recipes} Rezepte passen nicht auf die Liste. Nimm erst eins herunter.`);
      const isNew = !this.#db.prepare('SELECT 1 FROM shopping_recipes WHERE list_id = ? AND recipe_id = ?').get(listId, id);
      this.#db
        .prepare('INSERT INTO shopping_recipes (list_id, recipe_id, portions, added_by, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET portions = excluded.portions')
        .run(listId, id, portions, user.id, this.#iso());
      if (isNew) this.#remember(listId, 'recipe', id, user);
    })();
    this.#listeners.onNews();
  }

  removeRecipe(id: string, user: User): void {
    this.#db.prepare('DELETE FROM shopping_recipes WHERE list_id = ? AND recipe_id = ?').run(listOf(this.#db, user.id), id);
  }

  clear(user: User): void {
    this.#db.transaction(() => {
      const listId = listOf(this.#db, user.id);
      for (const table of ['shopping_recipes', 'shopping_items', 'shopping_ticks']) this.#db.prepare(`DELETE FROM ${table} WHERE list_id = ?`).run(listId);
    })();
  }

  /**
   * What a phone has changed, in its order. Each change is only made once, and only at its
   * own line. Returns how many could not be made. They are not refused as an error, a
   * phone would send them for ever.
   */
  apply(changes: unknown, user: User): number {
    if (!Array.isArray(changes) || changes.length > SHOPPING_LIMITS.changes) throw new HttpError(400, 'Diese Änderung geht so nicht.');
    const count = this.#db.transaction(() => {
      // Wherever the person was when it happened: it goes to the list they are on now.
      const listId = listOf(this.#db, user.id);
      let dropped = 0;
      for (const raw of changes) {
        const change = readChange(raw);
        if (!change) {
          dropped += 1;
          continue;
        }
        const { changes: isNew } = this.#db.prepare('INSERT OR IGNORE INTO shopping_changes (user_id, id, created_at) VALUES (?, ?, ?)').run(user.id, change.id, this.#iso());
        if (isNew && !this.#make(change, listId, user)) dropped += 1;
      }
      return dropped;
    })();
    this.#listeners.onNews();
    return count;
  }

  /** Everybody who can be asked. Whoever is there or has been asked already is not among them. */
  people(user: User): Person[] {
    const listId = listOf(this.#db, user.id);
    const invited = new Set(this.#invited(listId).map(({ userId }) => userId));
    const collator = new Intl.Collator('de');
    return this.#db
      .prepare<[string], Person>('SELECT id, name FROM users JOIN shopping_members ON user_id = id WHERE active = 1 AND list_id <> ?')
      .all(listId)
      .filter(({ id }) => !invited.has(id))
      .sort((a, b) => collator.compare(a.name, b.name));
  }

  invite(toUserId: unknown, user: User): void {
    this.#db.transaction(() => {
      const listId = listOf(this.#db, user.id);
      const person = isId(toUserId) ? this.#db.prepare<[string], { id: string; name: string }>('SELECT id, name FROM users WHERE id = ? AND active = 1').get(toUserId) : undefined;
      if (!person) throw new HttpError(404, 'Dieses Konto gibt es nicht mehr. Wähl jemand anderen.');
      if (person.id === user.id) throw new HttpError(400, 'Dich selbst kannst du nicht einladen.');
      const members = membersOf(this.#db, listId);
      if (members.some(({ id }) => id === person.id)) throw new HttpError(409, `${person.name} ist schon dabei.`);
      if (members.length >= SHOPPING_LIMITS.members) throw new HttpError(409, `Ihr seid schon zu ${members.length}. Mehr Personen passen nicht auf eine Liste.`);
      this.#forgetOldInvites();
      const id = randomUUID();
      const { changes } = this.#db
        .prepare('INSERT OR IGNORE INTO shopping_invites (id, list_id, from_user_id, to_user_id, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(id, listId, user.id, person.id, this.#iso());
      if (changes === 0) throw new HttpError(409, `${person.name} ist schon eingeladen.`);
      this.#listeners.onInvite({ id, toUserId: person.id, from: user.name });
    })();
    this.#listeners.onNews();
  }

  /** Everyone on the list may do that. */
  withdraw(inviteId: string, user: User): void {
    const { changes } = this.#db.prepare('DELETE FROM shopping_invites WHERE id = ? AND list_id = ?').run(inviteId, listOf(this.#db, user.id));
    if (changes === 0) throw new HttpError(404, 'Diese Einladung ist nicht mehr offen.');
  }

  decline(inviteId: string, user: User): void {
    const { changes } = this.#db.prepare('DELETE FROM shopping_invites WHERE id = ? AND to_user_id = ?').run(inviteId, user.id);
    if (changes === 0) throw gone();
  }

  /** Puts both lists together, or changes nothing at all. */
  accept(inviteId: string, user: User): void {
    this.#db.transaction(() => {
      const target = this.#db
        .prepare<[string, string, string], string>('SELECT list_id FROM shopping_invites WHERE id = ? AND to_user_id = ? AND created_at > ?')
        .pluck()
        .get(inviteId, user.id, this.#oldestInvite());
      if (!target) throw gone();
      const own = listOf(this.#db, user.id);
      const others = membersOf(this.#db, own).filter(({ id }) => id !== user.id);
      if (others.length > 0) {
        throw new HttpError(409, `Du teilst schon eine Liste mit ${nameList(others.map(({ name }) => name))}. Tippe dort erst auf „Teilen beenden“, dann kannst du hier annehmen.`);
      }
      if (membersOf(this.#db, target).length >= SHOPPING_LIMITS.members) throw new HttpError(409, `Auf dieser Liste sind schon ${SHOPPING_LIMITS.members} Personen. Mehr passen nicht.`);
      this.#merge(own, target, user);
      this.#db.prepare('UPDATE shopping_members SET list_id = ?, joined_at = ? WHERE user_id = ?').run(target, this.#iso(), user.id);
      // Whoever was asked to join this person can still do so.
      this.#db.prepare('UPDATE OR IGNORE shopping_invites SET list_id = ? WHERE list_id = ?').run(target, own);
      this.#db.prepare('DELETE FROM shopping_invites WHERE list_id = ? AND to_user_id IN (SELECT user_id FROM shopping_members WHERE list_id = ?)').run(target, target);
      this.#db.prepare('DELETE FROM shopping_lists WHERE id = ?').run(own);
    })();
  }

  leave(user: User): void {
    leaveList(this.#db, user.id, this.#iso());
  }

  #merge(from: string, to: string, user: User): void {
    const states = [this.#read(to, user), this.#read(from, user)] as const;
    const count = (ids: string[]) => new Set(ids).size;
    const recipes = count(states.flatMap((state) => state.recipes.map(({ id }) => id)));
    const items = count(states.flatMap((state) => state.items.map(({ id }) => id)));
    const tooMany = [
      ...(recipes > SHOPPING_LIMITS.recipes ? [`${recipes} Rezepte, höchstens ${SHOPPING_LIMITS.recipes} passen`] : []),
      ...(items > SHOPPING_LIMITS.items ? [`${items} eigene Einträge, höchstens ${SHOPPING_LIMITS.items} passen`] : []),
    ];
    if (tooMany.length > 0) throw new HttpError(409, `Zusammen wären es ${tooMany.join(', und ')}. Nehmt erst etwas herunter. Es hat sich nichts geändert.`);

    const done = states.map((state) => new Set(makeList(state, this.#shop).flatMap(({ key, isDone }) => (isDone ? [key] : []))));
    copyLines(this.#db, from, to);
    const needs = new Map(makeList(this.#read(to, user), this.#shop).map(({ key, amounts }) => [key, boughtOf(amounts)]));
    const keep = this.#db.prepare('UPDATE shopping_ticks SET amounts = ? WHERE list_id = ? AND item_key = ?');
    const [there, here] = states;
    for (const [key, amounts] of Object.entries(here.ticks)) {
      if (!Object.hasOwn(there.ticks, key)) continue;
      if (done[0]!.has(key) && done[1]!.has(key)) {
        // Both amounts were rounded on their own and can be a little less than the rounded sum.
        // Whoever has bought both parts is not sent out for the rest.
        const both = merged(there.ticks[key]!, amounts, (a, b) => a + b);
        keep.run(JSON.stringify(merged(both, needs.get(key) ?? {}, Math.max)), to, key);
      } else if (done[1]!.has(key)) {
        // Theirs is from when they needed less, and open again.
        this.#db.prepare('DELETE FROM shopping_ticks WHERE list_id = ? AND item_key = ?').run(to, key);
        this.#db.prepare('INSERT INTO shopping_ticks (list_id, item_key, amounts, ticked_by) SELECT ?, item_key, amounts, ticked_by FROM shopping_ticks WHERE list_id = ? AND item_key = ?').run(to, from, key);
      }
    }
  }

  /** When something has to be told next, or null. */
  newsDueAt(): number | null {
    const due = this.#db
      .prepare<[number, number], number | null>('SELECT min(due_at) FROM (SELECT min(max(created_at) + ?, min(created_at) + ?) AS due_at FROM shopping_news GROUP BY list_id)')
      .pluck()
      .get(NEWS_AFTER_LAST, NEWS_AFTER_FIRST);
    // After a restart nobody has looked yet, although the list may be on their screen.
    return due == null ? null : Math.max(due, this.#startedAt + ON_SCREEN);
  }

  /** What is due, once. For everyone what the others have added and what is still to be bought. */
  takeNews(): ListNews[] {
    return this.#db.transaction(() => {
      const now = this.#now();
      const lists = this.#db
        .prepare<[number, number, number], string>('SELECT list_id FROM shopping_news GROUP BY list_id HAVING min(max(created_at) + ?, min(created_at) + ?) <= ?')
        .pluck()
        .all(NEWS_AFTER_LAST, NEWS_AFTER_FIRST, now);
      return lists.flatMap((listId) => {
        const texts = this.#stillOpen(listId);
        const news = this.#db
          .prepare<[string], { kind: string; entry_id: string; added_by: string; name: string; created_at: number }>(
            'SELECT kind, entry_id, added_by, name, shopping_news.created_at FROM shopping_news JOIN users ON id = added_by WHERE list_id = ? ORDER BY shopping_news.created_at, shopping_news.rowid',
          )
          .all(listId);
        this.#db.prepare('DELETE FROM shopping_news WHERE list_id = ?').run(listId);
        const members = this.#db.prepare<[string], { user_id: string; joined_at: string }>('SELECT user_id, joined_at FROM shopping_members WHERE list_id = ?').all(listId);
        return members.flatMap(({ user_id: userId, joined_at: joinedAt }) => {
          if (this.#isOnScreen(userId)) return [];
          const entries = new Map<string, { author: string; texts: string[] }>();
          for (const { kind, entry_id: id, added_by: by, name, created_at: time } of news) {
            const text = texts.get(`${kind}:${id}`);
            // What was there before this person came is nothing new to them.
            if (text === undefined || by === userId || time < Date.parse(joinedAt)) continue;
            entries.set(by, { author: name, texts: [...(entries.get(by)?.texts ?? []), text] });
          }
          return entries.size > 0 ? [{ userId, listId, entries: [...entries.values()] }] : [];
        });
      });
    })();
  }

  /** Whether it still makes sense to tell this person right now. */
  isCurrent(kind: 'invite' | 'shopping', subject: string, userId: string): boolean {
    if (kind === 'shopping') return listOf(this.#db, userId) === subject && !this.#isOnScreen(userId);
    return this.#db.prepare('SELECT 1 FROM shopping_invites WHERE id = ? AND to_user_id = ? AND created_at > ?').get(subject, userId, this.#oldestInvite()) !== undefined;
  }

  readonly #isOnScreen = (userId: string): boolean => this.#now() - (this.#lastSeen.get(userId) ?? -Infinity) < ON_SCREEN;

  /** On a list of one person there is nobody to tell. */
  #remember(listId: string, kind: 'item' | 'recipe', id: string, user: User): void {
    if (membersOf(this.#db, listId).length < 2) return;
    this.#db.prepare('INSERT OR IGNORE INTO shopping_news (list_id, kind, entry_id, added_by, created_at) VALUES (?, ?, ?, ?, ?)').run(listId, kind, id, user.id, this.#now());
  }

  /** How everything is called that is on the list and not done. A recipe is done when all of its lines are. */
  #stillOpen(listId: string): Map<string, string> {
    const state = this.#read(listId, NOBODY);
    const lines = makeList(state, this.#shop);
    const open = new Set(lines.flatMap(({ key, isDone }) => (isDone ? [] : [key])));
    const isOpen = (recipe: ShoppingRecipe) => makeList({ recipes: [recipe], items: [], ticks: {} }, this.#shop).some(({ key }) => open.has(key));
    return new Map([
      ...lines.flatMap(({ itemId, name, isDone }) => (itemId && !isDone ? [[`item:${itemId}`, name] as const] : [])),
      ...state.recipes.filter(isOpen).map(({ id, title }) => [`recipe:${id}`, title] as const),
    ]);
  }

  cleanUp(): void {
    this.#forgetOldInvites();
    this.#db.prepare('DELETE FROM shopping_changes WHERE created_at < ?').run(new Date(this.#now() - REMEMBERED).toISOString());
  }

  #make(change: ShoppingChange, listId: string, user: User): boolean {
    const { id: userId } = user;
    switch (change.type) {
      case 'tick':
        this.#db
          .prepare('INSERT INTO shopping_ticks (list_id, item_key, amounts, ticked_by) VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET amounts = excluded.amounts, ticked_by = excluded.ticked_by')
          .run(listId, change.key, JSON.stringify(change.amounts), userId);
        return true;
      case 'untick':
        this.#db.prepare('DELETE FROM shopping_ticks WHERE list_id = ? AND item_key = ?').run(listId, change.key);
        return true;
      case 'remove':
        this.#db.prepare('DELETE FROM shopping_items WHERE list_id = ? AND id = ?').run(listId, change.itemId);
        return true;
      case 'add': {
        const count = this.#db.prepare<[string], number>('SELECT count(*) FROM shopping_items WHERE list_id = ?').pluck().get(listId)!;
        if (count >= SHOPPING_LIMITS.items) return false;
        const { changes: isNew } = this.#db.prepare('INSERT OR IGNORE INTO shopping_items (list_id, id, text, added_by, created_at) VALUES (?, ?, ?, ?, ?)').run(listId, change.item.id, change.item.text, userId, this.#iso());
        if (isNew) this.#remember(listId, 'item', change.item.id, user);
        return true;
      }
    }
  }

  #read(listId: string, user: User): ShoppingState {
    const recipes = this.#db
      .prepare<[string], { recipe_id: string; portions: number }>(
        `SELECT recipe_id, portions FROM shopping_recipes JOIN recipes ON recipes.id = recipe_id
         WHERE list_id = ? AND deleted_at IS NULL ORDER BY shopping_recipes.created_at, recipe_id`,
      )
      .all(listId)
      .map(({ recipe_id, portions }) => {
        const { id, title, coverImageId, illustrationId, isPainting, basePortions, ingredients } = this.#recipes.get(recipe_id, user);
        return { id, title, coverImageId, illustrationId, isPainting, basePortions, ingredients, portions };
      });
    const items = this.#db.prepare<[string], ShoppingItem>('SELECT id, text FROM shopping_items WHERE list_id = ? ORDER BY rowid').all(listId);
    const ticks = this.#db
      .prepare<[string], { item_key: string; amounts: string; ticked_by: string; name: string | null }>(
        'SELECT item_key, amounts, ticked_by, name FROM shopping_ticks LEFT JOIN users ON id = ticked_by WHERE list_id = ?',
      )
      .all(listId);
    const members = membersOf(this.#db, listId);
    return {
      recipes,
      items,
      ticks: Object.fromEntries(ticks.map(({ item_key: key, amounts }) => [key, JSON.parse(amounts) as Bought])),
      tickedBy: Object.fromEntries(ticks.flatMap(({ item_key: key, ticked_by: by, name }) => (name && by !== user.id ? [[key, name]] : []))),
      sharing: {
        members: members.filter(({ id }) => id !== user.id).map(({ name }) => name),
        invited: this.#invited(listId).map(({ id, name }) => ({ id, name })),
        invitations: this.#invitations(user),
      },
    };
  }

  #invited(listId: string): { id: string; userId: string; name: string }[] {
    return this.#db
      .prepare<[string, string], { id: string; userId: string; name: string }>(
        `SELECT shopping_invites.id, users.id AS userId, name FROM shopping_invites JOIN users ON users.id = to_user_id
         WHERE list_id = ? AND shopping_invites.created_at > ? ORDER BY shopping_invites.created_at, name_key`,
      )
      .all(listId, this.#oldestInvite());
  }

  #invitations({ id: userId }: User): { id: string; from: string; members: string[] }[] {
    return this.#db
      .prepare<[string, string], { id: string; list_id: string; from_user_id: string; name: string }>(
        `SELECT shopping_invites.id, list_id, from_user_id, name FROM shopping_invites JOIN users ON users.id = from_user_id
         WHERE to_user_id = ? AND shopping_invites.created_at > ? ORDER BY shopping_invites.created_at, name_key`,
      )
      .all(userId, this.#oldestInvite())
      .map(({ id, list_id: listId, from_user_id: fromUserId, name }) => ({
        id,
        from: name,
        members: membersOf(this.#db, listId)
          .filter((member) => member.id !== fromUserId)
          .map((member) => member.name),
      }));
  }

  #forgetOldInvites(): void {
    this.#db.prepare('DELETE FROM shopping_invites WHERE created_at <= ?').run(this.#oldestInvite());
  }

  readonly #oldestInvite = (): string => new Date(this.#now() - INVITED).toISOString();

  #iso(): string {
    return new Date(this.#now()).toISOString();
  }
}
