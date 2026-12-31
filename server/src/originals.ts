import fs from 'node:fs';
import path from 'node:path';
import type { Database } from 'better-sqlite3';
import { HttpError } from './errors.ts';
import { originalsPath } from './paths.ts';
import type { Recipes } from './recipes.ts';
import type { User } from './users.ts';

const DAY = 24 * 60 * 60 * 1000;

/** Photos of the page a recipe was read from. Kept only if someone wanted that. */
export class Originals {
  readonly #db: Database;
  readonly #dir: string;
  readonly #recipes: Recipes;
  readonly #now: () => number;

  constructor(db: Database, dataDir: string, recipes: Recipes, now: () => number) {
    this.#db = db;
    this.#dir = originalsPath(dataDir);
    this.#recipes = recipes;
    this.#now = now;
  }

  /** `files` are the photos by their id. They are copied, whoever has them removes them. */
  keep(recipeId: string, files: { id: string; file: string }[]): void {
    fs.mkdirSync(this.#dir, { recursive: true });
    files.forEach(({ id, file }, position) => {
      // The file goes first, an entry must never point to nothing. Written anew, so that
      // the backup sees when it came here.
      fs.copyFileSync(file, this.#path(id));
      this.#db.prepare('INSERT INTO recipe_originals (id, recipe_id, position) VALUES (?, ?, ?)').run(id, recipeId, position);
    });
  }

  /** Name of the file below the folder of the originals. For everyone who can open the recipe. */
  find(recipeId: string, id: string, user: User): string {
    if (!this.#recipes.get(recipeId, user).originals.includes(id)) throw new HttpError(404, 'Dieses Original gibt es nicht mehr.');
    return `${id}.webp`;
  }

  remove(recipeId: string, user: User): void {
    const { canEdit } = this.#recipes.get(recipeId, user);
    if (!canEdit) throw new HttpError(403, 'Das Original kannst du nicht löschen, das Rezept ist nicht deins.');
    const ids = this.#db.prepare<[string], string>('DELETE FROM recipe_originals WHERE recipe_id = ? RETURNING id').pluck().all(recipeId);
    for (const id of ids) fs.rmSync(this.#path(id), { force: true });
  }

  /** Files without an entry: the recipe is gone for good, or saving it did not work. */
  cleanUp(): void {
    if (!fs.existsSync(this.#dir)) return;
    const known = new Set(this.#db.prepare<[], string>('SELECT id FROM recipe_originals').pluck().all().map((id) => this.#path(id)));
    for (const name of fs.readdirSync(this.#dir)) {
      const file = path.join(this.#dir, name);
      if (!known.has(file) && fs.statSync(file).mtimeMs < this.#now() - DAY) fs.rmSync(file);
    }
  }

  #path(id: string): string {
    return path.join(this.#dir, `${id}.webp`);
  }
}
