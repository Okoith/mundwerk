import type { Database } from 'better-sqlite3';
import { HttpError, StageError } from './errors.ts';
import type { Images } from './images.ts';
import type { Painter } from './painter.ts';
import { type Scene, readScene } from './picture-scene.ts';
import { finishGently } from './queue.ts';
import type { Recipes } from './recipes.ts';
import type { Settings } from './settings.ts';
import { describePainting } from './stage-messages.ts';
import type { User } from './users.ts';

/** On its own a picture is painted once, and once more after an error. */
const MAX_ATTEMPTS = 2;
/** After an error that has nothing to do with the recipe. */
const REST = 60 * 60 * 1000;
/** While a recording or "Aufräumen" is being worked on. */
const PATIENCE = 5000;

/** No picture would succeed now, so nobody uses up an attempt. */
const NOT_THE_RECIPE = new Set(['tidy_month_limit', 'tidy_key_missing', 'tidy_key_invalid', 'tidy_billing', 'tidy_model_unknown', 'tidy_unavailable']);

type Status = 'waiting' | 'painting' | 'ready' | 'failed' | 'removed';

interface Row {
  recipe_id: string;
  status: Status;
  error: string | null;
  attempts: number;
  requested_by: string | null;
  scene: string | null;
}

export interface IllustrationsOptions {
  db: Database;
  recipes: Recipes;
  images: Images;
  painter: Painter;
  settings: Settings;
  now: () => number;
  /** Whether something more important is going on. */
  isBusy: () => boolean;
  patience?: number;
}

/** All recipes that may get a picture on their own. */
const CANDIDATES = `
  SELECT recipes.id FROM recipes LEFT JOIN illustrations ON illustrations.recipe_id = recipes.id
  WHERE deleted_at IS NULL AND cover_image_id IS NULL AND illustration_id IS NULL
    AND (status IS NULL OR (status = 'failed' AND requested_by IS NULL AND attempts < ${MAX_ATTEMPTS}))`;

/**
 * Paints pictures in the background, one at a time. The rows of the table are the queue, so
 * after a restart it goes on where it was.
 */
export class Illustrations {
  readonly #options: IllustrationsOptions;
  #running: { recipeId: string; stop: AbortController } | undefined;
  #loop: Promise<void> | undefined;
  #isStopped = true;
  /** Nothing is painted on its own before that. */
  #restsUntil = 0;
  #reason: string | null = null;
  #timer: NodeJS.Timeout | undefined;
  #hurry: (() => void) | undefined;

  constructor(options: IllustrationsOptions) {
    this.#options = options;
  }

  start(): void {
    this.#isStopped = false;
    // Begun by the last run of the server. What was answered already is only drawn again.
    this.#db.prepare("UPDATE illustrations SET status = 'waiting' WHERE status = 'painting'").run();
    this.wake();
    this.#timer = setInterval(() => this.wake(), REST / 4);
    this.#timer.unref();
  }

  async stop(): Promise<void> {
    this.#isStopped = true;
    clearInterval(this.#timer);
    this.#hurry?.();
    if (this.#loop) await finishGently(this.#loop, this.#running?.stop ?? new AbortController());
  }

  /** Something has changed that could mean more work. Cheap if there is none. */
  wake(): void {
    if (this.#isStopped) return;
    this.#enqueue();
    this.#loop ??= this.#work().finally(() => {
      this.#loop = undefined;
      if (!this.#isStopped && this.#next()) this.wake();
    });
  }

  /** "Neu malen". The old picture stays until the new one is there. */
  repaint(recipeId: string, user: User): void {
    const { hasPhoto, hasPicture } = this.#mayChange(recipeId, user);
    if (hasPhoto) throw new HttpError(409, 'Dieses Rezept hat ein eigenes Titelbild. Entferne es zuerst, dann malen wir eins.');
    if (this.#options.painter.problem) throw new HttpError(409, describePainting('tidy_key_missing'));
    const row = this.#row(recipeId);
    if (!row && !hasPicture) throw new HttpError(409, 'Für dieses Rezept gibt es noch kein gemaltes Bild.');
    // Tapped twice, or it is on its way already.
    if (row && ['waiting', 'painting'].includes(row.status)) return;
    this.#db
      .prepare(
        `INSERT INTO illustrations (recipe_id, status, requested_by, updated_at) VALUES (?, 'waiting', ?, ?)
         ON CONFLICT (recipe_id) DO UPDATE SET status = 'waiting', error = NULL, attempts = 0, requested_by = excluded.requested_by,
           scene = NULL, updated_at = excluded.updated_at`,
      )
      .run(recipeId, user.id, this.#iso());
    this.wake();
  }

  /** "Bild entfernen". It does not come back on its own. */
  remove(recipeId: string, user: User): void {
    this.#mayChange(recipeId, user);
    this.#db.transaction(() => {
      this.#db.prepare('UPDATE recipes SET illustration_id = NULL WHERE id = ?').run(recipeId);
      this.#db
        .prepare(
          `INSERT INTO illustrations (recipe_id, status, updated_at) VALUES (?, 'removed', ?)
           ON CONFLICT (recipe_id) DO UPDATE SET status = 'removed', error = NULL, scene = NULL, updated_at = excluded.updated_at`,
        )
        .run(recipeId, this.#iso());
    })();
    if (this.#running?.recipeId === recipeId) this.#running.stop.abort();
  }

  /** For the administration. */
  state(): { isOn: boolean; waiting: number; painted: number; failed: number; reason: string | null } {
    const count = (status: Status) => this.#db.prepare<[Status], number>('SELECT count(*) FROM illustrations JOIN recipes ON recipes.id = recipe_id WHERE status = ? AND deleted_at IS NULL').pluck().get(status)!;
    const isOn = this.#options.settings.get('paintAutomatically');
    return {
      isOn,
      waiting: count('waiting') + count('painting'),
      painted: this.#db.prepare<[], number>('SELECT count(*) FROM recipes WHERE illustration_id IS NOT NULL AND deleted_at IS NULL').pluck().get()!,
      failed: count('failed'),
      reason: isOn && this.#isResting() ? this.#reason : null,
    };
  }

  setAutomatic(isOn: boolean, user: User): void {
    this.#options.settings.set('paintAutomatically', isOn, user);
    // Whoever switches it on wants to see now whether it works.
    this.#restsUntil = 0;
    if (!isOn) this.#standDown();
    this.wake();
  }

  /** The limit was changed, so it may fit again. */
  retryNow(): void {
    this.#restsUntil = 0;
    this.wake();
  }

  get #db(): Database {
    return this.#options.db;
  }

  #iso(): string {
    return new Date(this.#options.now()).toISOString();
  }

  #isResting(): boolean {
    return this.#options.now() < this.#restsUntil;
  }

  #row(recipeId: string): Row | undefined {
    return this.#db.prepare<[string], Row>('SELECT * FROM illustrations WHERE recipe_id = ?').get(recipeId);
  }

  #mayChange(recipeId: string, user: User): { hasPhoto: boolean; hasPicture: boolean } {
    const { canEdit, coverImageId, illustrationId } = this.#options.recipes.get(recipeId, user);
    if (!canEdit) throw new HttpError(403, 'Das Bild kannst du nicht ändern, das Rezept ist nicht deins.');
    return { hasPhoto: coverImageId !== null, hasPicture: illustrationId !== null };
  }

  /** Only what is really going to be painted waits. Everything else would show a promise nobody keeps. */
  #enqueue(): void {
    const { painter, settings } = this.#options;
    if (!settings.get('paintAutomatically') || painter.problem || this.#isResting()) return;
    this.#db
      .prepare(
        `INSERT INTO illustrations (recipe_id, status, updated_at) SELECT id, 'waiting', ? FROM (${CANDIDATES}) WHERE true
         ON CONFLICT (recipe_id) DO UPDATE SET status = 'waiting', error = NULL, updated_at = excluded.updated_at`,
      )
      .run(this.#iso());
  }

  /** Back to how it was before "#enqueue". What was asked for by a person stays. */
  #standDown(): void {
    this.#db.transaction(() => {
      this.#db.prepare("DELETE FROM illustrations WHERE status = 'waiting' AND requested_by IS NULL AND attempts = 0").run();
      this.#db.prepare("UPDATE illustrations SET status = 'failed', error = 'interrupted' WHERE status = 'waiting' AND requested_by IS NULL").run();
    })();
  }

  /** What people asked for comes first, then the newest recipe. */
  #next(): Row | undefined {
    return this.#db
      .prepare<[], Row>(
        `SELECT illustrations.* FROM illustrations JOIN recipes ON recipes.id = recipe_id
         WHERE status = 'waiting' AND deleted_at IS NULL
         ORDER BY requested_by IS NULL, attempts, recipes.created_at DESC, recipes.id LIMIT 1`,
      )
      .get();
  }

  async #work(): Promise<void> {
    // After the caller, who may still want to describe what is waiting.
    await Promise.resolve();
    for (let row; !this.#isStopped && (row = this.#next()); ) {
      if (this.#options.isBusy()) {
        await this.#pause();
        continue;
      }
      const stop = new AbortController();
      this.#running = { recipeId: row.recipe_id, stop };
      try {
        await this.#paint(row, stop.signal);
      } catch (error) {
        // Removed meanwhile, or goes on after the restart.
        if (!stop.signal.aborted) this.#fail(row, error);
      } finally {
        this.#running = undefined;
      }
    }
  }

  #pause(): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, this.#options.patience ?? PATIENCE);
      this.#hurry = () => (clearTimeout(timer), resolve());
    });
  }

  async #paint({ recipe_id: id, requested_by: requestedBy, ...row }: Row, signal: AbortSignal): Promise<void> {
    const { recipes, painter, images } = this.#options;
    const recipe = recipes.forPicture(id);
    // Got a photo of its own meanwhile. If that one goes, it is its turn again.
    if (!recipe || recipe.coverImageId) return void this.#db.prepare('DELETE FROM illustrations WHERE recipe_id = ?').run(id);
    if (row.attempts >= MAX_ATTEMPTS) throw new StageError('interrupted');
    this.#db.prepare("UPDATE illustrations SET status = 'painting', attempts = attempts + 1, updated_at = ? WHERE recipe_id = ?").run(this.#iso(), id);
    let scene = row.scene ? readScene(JSON.parse(row.scene)) : null;
    if (!scene) {
      ({ scene } = await painter.compose(recipe, { userId: requestedBy, isAutomatic: requestedBy === null, key: id, signal }));
      this.#db.prepare('UPDATE illustrations SET scene = ? WHERE recipe_id = ?').run(JSON.stringify({ fits: true, ...scene } satisfies Scene & { fits: true }), id);
    }
    signal.throwIfAborted();
    await images.addIllustration(scene, recipe.authorId, (imageId) => {
      signal.throwIfAborted();
      // Without "updated_at": whoever is editing the recipe right now can still save it.
      this.#db.prepare('UPDATE recipes SET illustration_id = ? WHERE id = ?').run(imageId, id);
      this.#db.prepare("UPDATE illustrations SET status = 'ready', error = NULL, updated_at = ? WHERE recipe_id = ?").run(this.#iso(), id);
    });
  }

  #fail({ recipe_id: id, requested_by: requestedBy }: Row, error: unknown): void {
    const code = error instanceof StageError ? error.code : 'unknown';
    if (code === 'unknown') console.error('Painting failed:', error);
    else console.error(`Painting failed: ${code}`);
    const isAutomatic = requestedBy === null;
    this.#db.prepare("UPDATE illustrations SET status = 'failed', error = ?, updated_at = ? WHERE recipe_id = ?").run(code, this.#iso(), id);
    if (!isAutomatic) return;
    if (NOT_THE_RECIPE.has(code)) this.#db.prepare('UPDATE illustrations SET attempts = attempts - 1 WHERE recipe_id = ?').run(id);
    // Asking again would give the same answer.
    if (code === 'picture_no_blocks') this.#db.prepare('UPDATE illustrations SET attempts = ? WHERE recipe_id = ?').run(MAX_ATTEMPTS, id);
    // Our own limit at Anthropic is reported like a request that was not accepted, see claude.ts.
    if (NOT_THE_RECIPE.has(code) || code === 'tidy_not_accepted') {
      this.#restsUntil = this.#options.now() + REST;
      this.#reason = describePainting(code, true);
      this.#standDown();
      // Never really begun, so it is as if nothing had happened.
      this.#db.prepare("DELETE FROM illustrations WHERE recipe_id = ? AND attempts = 0").run(id);
    } else this.#enqueue();
  }
}
