import type { Database } from 'better-sqlite3';
import type { TidyJob } from '../../shared/draft.ts';
import type { RecipeContent } from '../../shared/recipe.ts';
import { HttpError, StageError } from './errors.ts';
import { finishGently } from './queue.ts';
import type { RecipeWriter } from './recipe-writer.ts';
import { describeFailure } from './stage-messages.ts';
import type { User } from './users.ts';

const DAY = 24 * 60 * 60 * 1000;
/** Nobody comes back to a proposal after that, and it is only a proposal. */
const KEPT_DAYS = 7;
const MAX_ATTEMPTS = 2;

interface JobRow {
  id: string;
  user_id: string;
  status: TidyJob['status'];
  input: string;
  result: string | null;
  error: string | null;
  attempts: number;
}

const gone = () => new HttpError(404, 'Diesen Vorschlag gibt es nicht mehr.', { code: 'tidy_gone' });

/**
 * "Aufräumen" in the editor. Runs here and not in the request, so nobody has to wait with
 * the phone in the hand, and a lost connection does not cost a second call.
 */
export class TidyJobs {
  readonly #db: Database;
  readonly #writer: RecipeWriter;
  readonly #now: () => number;
  readonly #running = new Map<string, { stop: AbortController; done: Promise<void> }>();
  #isStopped = true;

  constructor(db: Database, writer: RecipeWriter, now: () => number) {
    this.#db = db;
    this.#writer = writer;
    this.#now = now;
  }

  /** The same id again changes nothing, the answer to the first attempt may have got lost. */
  add(id: string, input: RecipeContent, user: User): TidyJob {
    const known = this.#row(id);
    if (known) return this.get(id, user);
    if (this.#writer.problem) throw new HttpError(409, describeFailure('tidy_key_missing'));
    if (input.ingredients.length === 0 && input.steps.length === 0) throw new HttpError(400, 'Schreib zuerst ein paar Zutaten oder Schritte.');
    // One editor, one proposal. An older one would only be paid for nothing.
    for (const other of this.#db.prepare<[string], string>("SELECT id FROM tidy_jobs WHERE user_id = ? AND status = 'waiting'").pluck().all(user.id)) {
      this.#remove(other);
    }
    this.#db
      .prepare("INSERT INTO tidy_jobs (id, user_id, status, input, created_at) VALUES (?, ?, 'waiting', ?, ?)")
      .run(id, user.id, JSON.stringify(input), new Date(this.#now()).toISOString());
    this.#begin(id);
    return this.get(id, user);
  }

  get(id: string, user: User): TidyJob {
    const row = this.#own(id, user);
    return {
      id,
      status: row.status,
      input: JSON.parse(row.input) as RecipeContent,
      result: row.result ? (JSON.parse(row.result) as RecipeContent) : null,
      error: row.status === 'failed' ? describeFailure(row.error) : null,
    };
  }

  remove(id: string, user: User): void {
    this.#own(id, user);
    this.#remove(id);
  }

  get isBusy(): boolean {
    return this.#running.size > 0;
  }

  start(): void {
    this.#isStopped = false;
    for (const id of this.#db.prepare<[], string>("SELECT id FROM tidy_jobs WHERE status = 'waiting' ORDER BY created_at").pluck().all()) this.#begin(id);
  }

  async stop(): Promise<void> {
    this.#isStopped = true;
    await Promise.all([...this.#running.values()].map(({ stop, done }) => finishGently(done, stop)));
  }

  cleanUp(): number {
    const limit = new Date(this.#now() - KEPT_DAYS * DAY).toISOString();
    return this.#db.prepare("DELETE FROM tidy_jobs WHERE created_at <= ? AND status <> 'waiting'").run(limit).changes;
  }

  #begin(id: string): void {
    if (this.#isStopped || this.#running.has(id)) return;
    const stop = new AbortController();
    this.#running.set(id, { stop, done: this.#work(id, stop.signal).finally(() => this.#running.delete(id)) });
  }

  async #work(id: string, signal: AbortSignal): Promise<void> {
    try {
      const row = this.#db
        .prepare<[string], JobRow>('UPDATE tidy_jobs SET attempts = attempts + 1 WHERE id = ? RETURNING *')
        .get(id)!;
      if (row.attempts > MAX_ATTEMPTS) throw new StageError('interrupted');
      const { result } = await this.#writer.tidy(JSON.parse(row.input) as RecipeContent, row.user_id, signal);
      this.#db.prepare("UPDATE tidy_jobs SET status = 'ready', result = ? WHERE id = ?").run(JSON.stringify(result), id);
    } catch (error) {
      // Discarded, or goes on after the restart.
      if (signal.aborted) return;
      const code = error instanceof StageError ? error.code : 'unknown';
      if (code === 'unknown') console.error('Tidying up failed:', error);
      this.#db.prepare("UPDATE tidy_jobs SET status = 'failed', error = ? WHERE id = ?").run(code, id);
    }
  }

  #remove(id: string): void {
    this.#db.prepare('DELETE FROM tidy_jobs WHERE id = ?').run(id);
    this.#running.get(id)?.stop.abort();
  }

  #row(id: string): JobRow | undefined {
    return this.#db.prepare<[string], JobRow>('SELECT * FROM tidy_jobs WHERE id = ?').get(id);
  }

  #own(id: string, user: User): JobRow {
    const row = this.#row(id);
    if (row?.user_id !== user.id) throw gone();
    return row;
  }
}
