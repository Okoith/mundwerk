import type { Database } from 'better-sqlite3';
import { searchTerms, searchText } from '../../shared/search.ts';

const COLUMNS = ['title', 'description', 'ingredients', 'tags', 'author'] as const;
type Entry = Record<'id' | (typeof COLUMNS)[number], string>;

const SELECT = `
  SELECT recipes.id, title, description, users.name AS author,
    coalesce((SELECT group_concat(name, ' ') FROM ingredients WHERE recipe_id = recipes.id), '') AS ingredients,
    coalesce((SELECT group_concat(name, ' ') FROM recipe_tags JOIN tags ON tags.id = tag_id WHERE recipe_id = recipes.id), '') AS tags
  FROM recipes JOIN users ON users.id = author_id`;

/** Keeps the search index up to date. Recipes in the trash stay in it and are left out when searching. */
export class SearchIndex {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  /** Also covers a restored backup and changes to how texts are prepared. */
  rebuild(): void {
    this.#db.transaction(() => {
      this.#db.exec('DELETE FROM recipe_search');
      this.#add(this.#db.prepare<[], Entry>(SELECT).all());
    })();
  }

  update(recipeId: string): void {
    this.#replace(this.#db.prepare<[string], Entry>(`${SELECT} WHERE recipes.id = ?`).all(recipeId));
  }

  updateAuthor(userId: string): void {
    this.#replace(this.#db.prepare<[string], Entry>(`${SELECT} WHERE author_id = ?`).all(userId));
  }

  /** After recipes were deleted for good. */
  removeMissing(): void {
    this.#db.exec('DELETE FROM recipe_search WHERE recipe_id NOT IN (SELECT id FROM recipes)');
  }

  #replace(entries: Entry[]): void {
    const remove = this.#db.prepare('DELETE FROM recipe_search WHERE recipe_id = ?');
    for (const { id } of entries) remove.run(id);
    this.#add(entries);
  }

  #add(entries: Entry[]): void {
    const add = this.#db.prepare(`INSERT INTO recipe_search (recipe_id, ${COLUMNS.join(', ')}) VALUES (?, ?, ?, ?, ?, ?)`);
    for (const entry of entries) add.run(entry.id, ...COLUMNS.map((column) => searchText(entry[column])));
  }

  /** Ids of the recipes in which every word occurs somewhere. Those with all words in the title come first. */
  find(query: string): string[] {
    const terms = searchTerms(query);
    if (terms.length === 0) return [];
    const parameters: string[] = [];
    const conditions = terms.map((spellings) => {
      const either = spellings.map((word) => {
        // The index knows nothing shorter than three letters. Those count at the
        // beginning of words, in the middle they would find almost everything.
        if ([...word].length < 3) {
          parameters.push(`% ${word}%`);
          return `${COLUMNS.map((column) => `' ' || recipe_search.${column}`).join(' || ')} LIKE ?`;
        }
        // Only letters and digits are left, so nothing can break out of the quotes.
        parameters.push(`"${word}"`);
        return 'recipe_search.rowid IN (SELECT rowid FROM recipe_search WHERE recipe_search MATCH ?)';
      });
      return `(${either.join(' OR ')})`;
    });
    const hits = this.#db
      .prepare<string[], { id: string; title: string }>(
        `SELECT recipes.id, recipe_search.title FROM recipe_search JOIN recipes ON recipes.id = recipe_id
         WHERE deleted_at IS NULL AND ${conditions.join(' AND ')}
         ORDER BY recipes.created_at DESC, recipes.id`,
      )
      .all(...parameters);
    const inTitle = ({ title }: { title: string }) =>
      terms.every((spellings) => spellings.some((word) => ` ${title}`.includes([...word].length < 3 ? ` ${word}` : word)));
    return [...hits.filter(inTitle), ...hits.filter((hit) => !inTitle(hit))].map(({ id }) => id);
  }
}
