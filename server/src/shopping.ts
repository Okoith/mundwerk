import type { Database } from 'better-sqlite3';
import { isUnit } from '../../shared/amounts.ts';
import { LIMITS } from '../../shared/recipe.ts';
import { type Bought, SHOPPING_LIMITS, type Shop, type ShoppingChange, type ShoppingItem, type ShoppingState, makeList } from '../../shared/shopping.ts';
import { HttpError } from './errors.ts';
import type { Recipes } from './recipes.ts';
import type { User } from './users.ts';

const ID = /^[\w-]{8,64}$/;
/** A phone that was off for longer sends its changes only once anyway. */
const REMEMBERED = 60 * 24 * 60 * 60 * 1000;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isId = (value: unknown): value is string => typeof value === 'string' && ID.test(value);
const isKey = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= SHOPPING_LIMITS.key;
const isBought = (value: unknown): value is Bought =>
  isObject(value) && Object.entries(value).every(([unit, amount]) => isUnit(unit) && typeof amount === 'number' && Number.isFinite(amount) && amount >= 0);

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

/** The shopping lists. Everyone only ever gets to their own one, every statement names the user. */
export class ShoppingLists {
  readonly #db: Database;
  readonly #recipes: Recipes;
  readonly #shop: Shop;
  readonly #now: () => number;

  constructor(db: Database, recipes: Recipes, shop: Shop, now: () => number) {
    this.#db = db;
    this.#recipes = recipes;
    this.#shop = shop;
    this.#now = now;
  }

  get(user: User): ShoppingState {
    return this.#db.transaction(() => {
      const state = this.#read(user);
      // Otherwise the line would be ticked already when it comes back next week.
      const keys = new Set(makeList(state, this.#shop).map(({ key }) => key));
      const forget = this.#db.prepare('DELETE FROM shopping_ticks WHERE user_id = ? AND item_key = ?');
      for (const key of Object.keys(state.ticks)) {
        if (keys.has(key)) continue;
        forget.run(user.id, key);
        delete state.ticks[key];
      }
      return state;
    })();
  }

  setRecipe(id: string, portions: unknown, user: User): void {
    if (!Number.isInteger(portions) || (portions as number) < 1 || (portions as number) > LIMITS.portions) {
      throw new HttpError(400, `Wähl zwischen 1 und ${LIMITS.portions} Portionen.`);
    }
    this.#db.transaction(() => {
      // Refuses what is gone or in the trash.
      this.#recipes.get(id, user);
      const others = this.#db.prepare<[string, string], number>('SELECT count(*) FROM shopping_recipes WHERE user_id = ? AND recipe_id <> ?').pluck().get(user.id, id)!;
      if (others >= SHOPPING_LIMITS.recipes) throw new HttpError(409, `Mehr als ${SHOPPING_LIMITS.recipes} Rezepte passen nicht auf die Liste. Nimm erst eins herunter.`);
      this.#db
        .prepare('INSERT INTO shopping_recipes (user_id, recipe_id, portions, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET portions = excluded.portions')
        .run(user.id, id, portions, this.#iso());
    })();
  }

  removeRecipe(id: string, user: User): void {
    this.#db.prepare('DELETE FROM shopping_recipes WHERE user_id = ? AND recipe_id = ?').run(user.id, id);
  }

  clear(user: User): void {
    this.#db.transaction(() => {
      for (const table of ['shopping_recipes', 'shopping_items', 'shopping_ticks']) this.#db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).run(user.id);
    })();
  }

  /**
   * What a phone has changed, in its order. Each change is only made once, and only at its
   * own line. Returns how many could not be made. They are not refused as an error, a
   * phone would send them for ever.
   */
  apply(changes: unknown, user: User): number {
    if (!Array.isArray(changes) || changes.length > SHOPPING_LIMITS.changes) throw new HttpError(400, 'Diese Änderung geht so nicht.');
    return this.#db.transaction(() => {
      let dropped = 0;
      for (const raw of changes) {
        const change = readChange(raw);
        if (!change) {
          dropped += 1;
          continue;
        }
        const { changes: isNew } = this.#db.prepare('INSERT OR IGNORE INTO shopping_changes (user_id, id, created_at) VALUES (?, ?, ?)').run(user.id, change.id, this.#iso());
        if (isNew && !this.#make(change, user)) dropped += 1;
      }
      return dropped;
    })();
  }

  cleanUp(): void {
    this.#db.prepare('DELETE FROM shopping_changes WHERE created_at < ?').run(new Date(this.#now() - REMEMBERED).toISOString());
  }

  #make(change: ShoppingChange, { id: userId }: User): boolean {
    switch (change.type) {
      case 'tick':
        this.#db
          .prepare('INSERT INTO shopping_ticks (user_id, item_key, amounts) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET amounts = excluded.amounts')
          .run(userId, change.key, JSON.stringify(change.amounts));
        return true;
      case 'untick':
        this.#db.prepare('DELETE FROM shopping_ticks WHERE user_id = ? AND item_key = ?').run(userId, change.key);
        return true;
      case 'remove':
        this.#db.prepare('DELETE FROM shopping_items WHERE user_id = ? AND id = ?').run(userId, change.itemId);
        return true;
      case 'add': {
        const count = this.#db.prepare<[string], number>('SELECT count(*) FROM shopping_items WHERE user_id = ?').pluck().get(userId)!;
        if (count >= SHOPPING_LIMITS.items) return false;
        this.#db.prepare('INSERT OR IGNORE INTO shopping_items (user_id, id, text, created_at) VALUES (?, ?, ?, ?)').run(userId, change.item.id, change.item.text, this.#iso());
        return true;
      }
    }
  }

  #read(user: User): ShoppingState {
    const recipes = this.#db
      .prepare<[string], { recipe_id: string; portions: number }>(
        `SELECT recipe_id, portions FROM shopping_recipes JOIN recipes ON recipes.id = recipe_id
         WHERE user_id = ? AND deleted_at IS NULL ORDER BY shopping_recipes.created_at, recipe_id`,
      )
      .all(user.id)
      .map(({ recipe_id, portions }) => {
        const { id, title, coverImageId, illustrationId, isPainting, basePortions, ingredients } = this.#recipes.get(recipe_id, user);
        return { id, title, coverImageId, illustrationId, isPainting, basePortions, ingredients, portions };
      });
    const items = this.#db.prepare<[string], ShoppingItem>('SELECT id, text FROM shopping_items WHERE user_id = ? ORDER BY rowid').all(user.id);
    const ticks = this.#db.prepare<[string], { item_key: string; amounts: string }>('SELECT item_key, amounts FROM shopping_ticks WHERE user_id = ?').all(user.id);
    return { recipes, items, ticks: Object.fromEntries(ticks.map(({ item_key: key, amounts }) => [key, JSON.parse(amounts) as Bought])) };
  }

  #iso(): string {
    return new Date(this.#now()).toISOString();
  }
}
