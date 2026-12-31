import { randomUUID } from 'node:crypto';
import type { Database } from 'better-sqlite3';
import { type Unit, fromBase, toBase } from '../../shared/amounts.ts';
import {
  type Category,
  type Recipe,
  type RecipeContent,
  type RecipeSummary,
  type StepIngredient,
  TRASH_DAYS,
  type TrashedRecipe,
  sameContent,
  textKey,
} from '../../shared/recipe.ts';
import { HttpError } from './errors.ts';
import { SearchIndex } from './search.ts';
import { describePainting } from './stage-messages.ts';
import type { User } from './users.ts';

const DAY = 24 * 60 * 60 * 1000;

interface RecipeRow {
  id: string;
  title: string;
  description: string;
  minutes: number | null;
  base_portions: number;
  author_id: string;
  author_name: string;
  updated_at: string;
  deleted_at: string | null;
  cover_image_id: string | null;
  illustration_id: string | null;
  picture_status: string | null;
  picture_error: string | null;
  /** All of its categories as JSON, so that lists need no query per recipe. */
  tag_names: string;
}

const SELECT = `
  SELECT recipes.*, users.name AS author_name,
    (SELECT json_group_array(name) FROM recipe_tags JOIN tags ON tags.id = tag_id WHERE recipe_id = recipes.id) AS tag_names,
    illustrations.status AS picture_status, illustrations.error AS picture_error
  FROM recipes JOIN users ON users.id = recipes.author_id LEFT JOIN illustrations ON illustrations.recipe_id = recipes.id`;

const collator = new Intl.Collator('de');

const summarize = (row: RecipeRow): RecipeSummary => ({
  id: row.id,
  title: row.title,
  minutes: row.minutes,
  coverImageId: row.cover_image_id,
  illustrationId: row.illustration_id,
  isPainting: row.picture_status === 'waiting' || row.picture_status === 'painting',
  tags: (JSON.parse(row.tag_names) as string[]).sort(collator.compare),
  author: { id: row.author_id, name: row.author_name },
});

const mayEdit = (user: User, row: RecipeRow) => user.is_admin === 1 || row.author_id === user.id;

/** A picture can be painted anew, or again after it was removed or did not work out. */
const describePicture = ({ illustration_id: imageId, picture_status: status, picture_error: error }: RecipeRow): Recipe['illustration'] => ({
  canPaint: imageId !== null || status === 'removed' || status === 'failed',
  error: status === 'failed' ? describePainting(error) : null,
});

const notFound = () => new HttpError(404, 'Dieses Rezept gibt es nicht mehr.', { code: 'recipe_gone' });

/** Someone else was faster. Carries their version, so the client can show or compare it. */
export class ConflictError extends HttpError {
  readonly current: Recipe;

  constructor(current: Recipe) {
    super(409, 'Dieses Rezept wurde inzwischen geändert.', { code: 'recipe_conflict' });
    this.current = current;
  }
}

export class Recipes {
  readonly #db: Database;
  readonly #now: () => number;
  readonly #index: SearchIndex;

  constructor(db: Database, now: () => number) {
    this.#db = db;
    this.#now = now;
    this.#index = new SearchIndex(db);
  }

  list(): RecipeSummary[] {
    return this.#db
      .prepare<[], RecipeRow>(`${SELECT} WHERE deleted_at IS NULL ORDER BY recipes.created_at DESC, recipes.id`)
      .all()
      .map(summarize);
  }

  get(id: string, user: User): Recipe {
    const row = this.#row(id);
    if (!row || row.deleted_at) throw notFound();
    return this.#describe(row, user);
  }

  /** What a picture is painted from, whoever is asking. Nothing if it is in the trash. */
  forPicture(id: string): (Pick<RecipeContent, 'title' | 'ingredients' | 'steps' | 'coverImageId'> & { authorId: string }) | undefined {
    const row = this.#row(id);
    if (!row || row.deleted_at) return undefined;
    return { title: row.title, coverImageId: row.cover_image_id, authorId: row.author_id, ...this.#parts(id) };
  }

  /** Regardless of case, for the question whether a recipe already exists. */
  byTitle(title: string): RecipeSummary[] {
    return this.list().filter((recipe) => textKey(recipe.title) === textKey(title));
  }

  tags(): string[] {
    return this.#db
      .prepare<[], string>(
        `SELECT name FROM tags WHERE id IN (
           SELECT tag_id FROM recipe_tags JOIN recipes ON recipes.id = recipe_id WHERE deleted_at IS NULL
         )`,
      )
      .pluck()
      .all()
      .sort(collator.compare);
  }

  /** Every category, also one that only recipes in the trash have. */
  categories(): Category[] {
    return this.#db
      .prepare<[], Category>(
        `SELECT tags.id, tags.name, count(*) FILTER (WHERE deleted_at IS NULL) AS recipes, count(deleted_at) AS trashed
         FROM tags JOIN recipe_tags ON tag_id = tags.id JOIN recipes ON recipes.id = recipe_id GROUP BY tags.id`,
      )
      .all()
      .sort((a, b) => collator.compare(a.name, b.name));
  }

  // The three below leave updated_at alone. Nobody wrote on the recipes, and an editor
  // that is open somewhere must still be able to save.

  renameCategory(id: string, name: string): void {
    this.#changeCategory(id, () => {
      const other = this.#db.prepare<[string, string], string>('SELECT name FROM tags WHERE name_key = ? AND id <> ?').pluck().get(textKey(name), id);
      if (other !== undefined) throw new HttpError(409, `Die Kategorie „${other}“ gibt es schon.`, { code: 'category_exists' });
      this.#db.prepare('UPDATE tags SET name = ?, name_key = ? WHERE id = ?').run(name, textKey(name), id);
    });
  }

  /** All recipes of the first get the second one, and the first disappears. */
  mergeCategory(id: string, into: string): void {
    this.#requireCategory(into);
    if (id === into) throw new HttpError(400, 'Such dir zum Zusammenlegen eine andere Kategorie aus.');
    this.#changeCategory(id, () => {
      this.#db
        .prepare('INSERT INTO recipe_tags (recipe_id, tag_id) SELECT recipe_id, ? FROM recipe_tags WHERE tag_id = ? ON CONFLICT DO NOTHING')
        .run(into, id);
      this.#deleteCategory(id);
    });
  }

  removeCategory(id: string): void {
    this.#changeCategory(id, () => this.#deleteCategory(id));
  }

  #requireCategory(id: string): void {
    if (this.#db.prepare('SELECT 1 FROM tags WHERE id = ?').get(id)) return;
    throw new HttpError(404, 'Diese Kategorie gibt es nicht mehr.', { code: 'category_gone' });
  }

  #deleteCategory(id: string): void {
    this.#db.prepare('DELETE FROM recipe_tags WHERE tag_id = ?').run(id);
    this.#db.prepare('DELETE FROM tags WHERE id = ?').run(id);
  }

  /** The search has to know the new name for every recipe that had the old one, the trash included. */
  #changeCategory(id: string, change: () => void): void {
    this.#db.transaction(() => {
      this.#requireCategory(id);
      const affected = this.#db.prepare<[string], string>('SELECT recipe_id FROM recipe_tags WHERE tag_id = ?').pluck().all(id);
      change();
      for (const recipeId of affected) this.#index.update(recipeId);
    })();
  }

  /**
   * Creates or changes a recipe. The id comes from the client, so sending the same
   * recipe twice cannot create two. `baseVersion` is the updated_at the changes are
   * based on, and null for a new recipe.
   */
  save(id: string, baseVersion: string | null, content: RecipeContent, user: User): Recipe {
    return this.#db.transaction(() => {
      const row = this.#row(id);
      if (row ? row.deleted_at : baseVersion !== null) throw notFound();
      if (row) {
        if (!mayEdit(user, row)) throw new HttpError(403, 'Dieses Rezept kannst du nicht ändern, es ist nicht deins.');
        const current = this.#describe(row, user);
        // The answer to an earlier attempt got lost, but it had worked.
        if (sameContent(current, content)) return current;
        if (row.updated_at !== baseVersion) throw new ConflictError(current);
      }

      this.#checkImages(id, content, user);

      // Two changes within a millisecond still need different versions.
      const time = Math.max(this.#now(), row ? Date.parse(row.updated_at) + 1 : 0);
      const now = new Date(time).toISOString();
      const values = [content.title, content.description, content.minutes, content.basePortions, content.coverImageId, now];
      if (row) {
        this.#db
          .prepare('UPDATE recipes SET title = ?, description = ?, minutes = ?, base_portions = ?, cover_image_id = ?, updated_at = ? WHERE id = ?')
          .run(...values, id);
      } else {
        this.#db
          .prepare(
            `INSERT INTO recipes (title, description, minutes, base_portions, cover_image_id, updated_at, id, author_id, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(...values, id, user.id, now);
        // In the same step, so that neither the recipe nor the news of it can be missing.
        this.#db.prepare('INSERT INTO push_news (recipe_id, created_at) VALUES (?, ?)').run(id, time);
      }
      this.#replaceParts(id, content);
      this.#index.update(id);
      return this.#describe(this.#row(id)!, user);
    })();
  }

  /** Moves a recipe to the trash. */
  remove(id: string, user: User): void {
    const row = this.#row(id);
    if (!row || row.deleted_at) throw notFound();
    if (!mayEdit(user, row)) throw new HttpError(403, 'Dieses Rezept kannst du nicht löschen, es ist nicht deins.');
    this.#db.transaction(() => {
      this.#db.prepare('UPDATE recipes SET deleted_at = ? WHERE id = ?').run(this.#iso(0), id);
      // Gone from all shopping lists, and it does not come back there if it is restored weeks later.
      this.#db.prepare('DELETE FROM shopping_recipes WHERE recipe_id = ?').run(id);
      // Restored later it is no news any more.
      this.#db.prepare('DELETE FROM push_news WHERE recipe_id = ?').run(id);
    })();
  }

  trash(): TrashedRecipe[] {
    return this.#db
      .prepare<[string], RecipeRow>(`${SELECT} WHERE deleted_at > ? ORDER BY deleted_at DESC, recipes.id`)
      .all(this.#trashLimit())
      .map((row) => ({
        ...summarize(row),
        daysLeft: Math.ceil((Date.parse(row.deleted_at!) + TRASH_DAYS * DAY - this.#now()) / DAY),
      }));
  }

  restore(id: string): void {
    // Time may be up although the cleanup has not come by yet.
    const { changes } = this.#db
      .prepare('UPDATE recipes SET deleted_at = NULL WHERE id = ? AND deleted_at > ?')
      .run(id, this.#trashLimit());
    if (changes === 0) throw new HttpError(404, 'Dieses Rezept liegt nicht mehr im Papierkorb.');
  }

  /** Removes for good what has been in the trash for 30 days. Returns how many. */
  purge(): number {
    return this.#db.transaction(() => {
      const { changes } = this.#db.prepare('DELETE FROM recipes WHERE deleted_at <= ?').run(this.#trashLimit());
      if (changes > 0) {
        this.#removeUnusedTags();
        this.#index.removeMissing();
      }
      return changes;
    })();
  }

  search(query: string): RecipeSummary[] {
    const ids = this.#index.find(query);
    const row = this.#db.prepare<[string], RecipeRow>(`${SELECT} WHERE recipes.id = ?`);
    return ids.map((id) => summarize(row.get(id)!));
  }

  /** What this person has marked, the latest first. */
  favorites(user: User): RecipeSummary[] {
    return this.#db
      .prepare<[string], RecipeRow>(
        `${SELECT} JOIN favorites ON favorites.recipe_id = recipes.id
         WHERE favorites.user_id = ? AND deleted_at IS NULL ORDER BY favorites.created_at DESC, recipes.id`,
      )
      .all(user.id)
      .map(summarize);
  }

  /** Works for every recipe, it only concerns the own list. */
  setFavorite(id: string, user: User, isFavorite: boolean): void {
    const row = this.#row(id);
    if (!row || row.deleted_at) throw notFound();
    if (isFavorite) {
      this.#db
        .prepare('INSERT INTO favorites (user_id, recipe_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING')
        .run(user.id, id, this.#iso(0));
    } else {
      this.#db.prepare('DELETE FROM favorites WHERE user_id = ? AND recipe_id = ?').run(user.id, id);
    }
  }

  /** What an app that does not know these fields yet would throw away by saving. */
  richParts(id: string): { hasImages: boolean; hasDescription: boolean; hasStepIngredients: boolean } {
    return {
      hasImages: this.#usedImages(id).size > 0,
      hasDescription: Boolean(this.#row(id)?.description),
      hasStepIngredients:
        this.#db
          .prepare('SELECT 1 FROM step_ingredients JOIN steps ON steps.id = step_id WHERE recipe_id = ?')
          .get(id) !== undefined,
    };
  }

  #usedImages(id: string): Set<string> {
    return new Set(
      this.#db
        .prepare<[string, string], string>(
          `SELECT cover_image_id FROM recipes WHERE id = ? AND cover_image_id IS NOT NULL
           UNION SELECT image_id FROM steps WHERE recipe_id = ? AND image_id IS NOT NULL`,
        )
        .pluck()
        .all(id, id),
    );
  }

  /** New images must be the own ones and unused, otherwise a recipe could show someone else's. */
  #checkImages(id: string, { coverImageId, steps }: RecipeContent, user: User): void {
    const used = this.#usedImages(id);
    const usable = this.#db
      .prepare<[string, string]>(
        `SELECT 1 FROM images WHERE id = ? AND owner_id = ? AND kind = 'photo'
           AND NOT EXISTS (SELECT 1 FROM recipes WHERE cover_image_id = images.id)
           AND NOT EXISTS (SELECT 1 FROM steps WHERE image_id = images.id)`,
      )
      .pluck();
    const check = (imageId: string | null, label: string) => {
      if (!imageId || used.has(imageId) || usable.get(imageId, user.id)) return;
      throw new HttpError(400, `${label} gibt es nicht mehr. Entferne es und wähl es noch einmal aus.`, { code: 'image_gone' });
    };
    check(coverImageId, 'Das Titelbild');
    steps.forEach(({ imageId }, index) => check(imageId, `Das Foto bei Schritt ${index + 1}`));
  }

  #row(id: string): RecipeRow | undefined {
    return this.#db.prepare<[string], RecipeRow>(`${SELECT} WHERE recipes.id = ?`).get(id);
  }

  #describe(row: RecipeRow, user: User): Recipe {
    return {
      ...summarize(row),
      description: row.description,
      basePortions: row.base_portions,
      updatedAt: row.updated_at,
      canEdit: mayEdit(user, row),
      illustration: mayEdit(user, row) ? describePicture(row) : null,
      isFavorite: this.#db.prepare('SELECT 1 FROM favorites WHERE user_id = ? AND recipe_id = ?').get(user.id, row.id) !== undefined,
      originals: this.#db.prepare<[string], string>('SELECT id FROM recipe_originals WHERE recipe_id = ? ORDER BY position').pluck().all(row.id),
      ...this.#parts(row.id),
    };
  }

  #parts(id: string): Pick<RecipeContent, 'ingredients' | 'steps'> {
    return {
      ingredients: this.#db
        .prepare<[string], { amount: number | null; unit: Unit; entered_unit: Unit; name: string }>(
          'SELECT amount, unit, entered_unit, name FROM ingredients WHERE recipe_id = ? ORDER BY position',
        )
        .all(id)
        .map(({ amount, unit, entered_unit, name }) => ({ ...fromBase({ amount, unit }, entered_unit), name })),
      steps: this.#db
        .prepare<[string], { text: string; imageId: string | null; ingredients: string }>(
          `SELECT text, image_id AS imageId, (
             SELECT json_group_array(json_object('index', ingredients.position, 'share', share) ORDER BY step_ingredients.position)
             FROM step_ingredients JOIN ingredients ON ingredients.id = ingredient_id WHERE step_id = steps.id
           ) AS ingredients FROM steps WHERE recipe_id = ? ORDER BY position`,
        )
        .all(id)
        .map((step) => ({ ...step, ingredients: JSON.parse(step.ingredients) as StepIngredient[] })),
    };
  }

  #replaceParts(id: string, { ingredients, steps, tags }: RecipeContent): void {
    for (const table of ['ingredients', 'steps', 'recipe_tags']) {
      this.#db.prepare(`DELETE FROM ${table} WHERE recipe_id = ?`).run(id);
    }
    const addIngredient = this.#db.prepare(
      'INSERT INTO ingredients (id, recipe_id, position, amount, unit, entered_unit, name) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    const ingredientIds = ingredients.map(() => randomUUID());
    ingredients.forEach((ingredient, position) => {
      const { amount, unit } = toBase(ingredient);
      addIngredient.run(ingredientIds[position], id, position, amount, unit, ingredient.unit, ingredient.name);
    });
    const addStep = this.#db.prepare('INSERT INTO steps (id, recipe_id, position, text, image_id) VALUES (?, ?, ?, ?, ?)');
    const assign = this.#db.prepare('INSERT INTO step_ingredients (step_id, ingredient_id, position, share) VALUES (?, ?, ?, ?)');
    steps.forEach((step, position) => {
      const stepId = randomUUID();
      addStep.run(stepId, id, position, step.text, step.imageId);
      step.ingredients.forEach(({ index, share }, place) => assign.run(stepId, ingredientIds[index], place, share));
    });
    for (const name of tags) {
      // An existing category keeps the spelling it was created with.
      this.#db
        .prepare('INSERT INTO tags (id, name, name_key) VALUES (?, ?, ?) ON CONFLICT (name_key) DO NOTHING')
        .run(randomUUID(), name, textKey(name));
      this.#db
        .prepare('INSERT INTO recipe_tags (recipe_id, tag_id) SELECT ?, id FROM tags WHERE name_key = ?')
        .run(id, textKey(name));
    }
    this.#removeUnusedTags();
  }

  /** A misspelled category disappears once no recipe uses it, the trash included. */
  #removeUnusedTags(): void {
    this.#db.prepare('DELETE FROM tags WHERE id NOT IN (SELECT tag_id FROM recipe_tags)').run();
  }

  #trashLimit(): string {
    return this.#iso(-TRASH_DAYS * DAY);
  }

  #iso(offset: number): string {
    return new Date(this.#now() + offset).toISOString();
  }
}
