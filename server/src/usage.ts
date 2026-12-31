import { randomUUID } from 'node:crypto';
import type { Database } from 'better-sqlite3';
import type { MonthUsage } from '../../shared/usage.ts';
import { StageError } from './errors.ts';
import type { Settings } from './settings.ts';

export type Purpose = 'recording' | 'photo' | 'tidy' | 'illustration' | 'trial';

export interface Tokens {
  input: number;
  output: number;
}

const MONTHS_SHOWN = 12;
const MICRO = 1_000_000;
/** What runs on its own stops here, so that something is left for recordings. */
const AUTOMATIC_SHARE = 0.75;

const calendar = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' });

/**
 * What the paid API costs. A call is entered before it begins, with the most it can cost.
 * So two at once cannot pass the limit together, and if the server dies in between, the
 * budget rather counts too much than too little.
 */
export class Usage {
  readonly #db: Database;
  readonly #settings: Settings;
  readonly #now: () => number;

  constructor(db: Database, settings: Settings, now: () => number) {
    this.#db = db;
    this.#settings = settings;
    this.#now = now;
  }

  /** Throws if a limit is reached. Without a user only the one for the month counts. */
  begin(userId: string | null, purpose: Purpose, model: string, maxCost: number, isAutomatic = false): string {
    return this.#db.transaction(() => {
      const day = calendar.format(this.#now());
      const spent = this.#db.prepare<[string], number>('SELECT total(cost) FROM ai_usage WHERE day LIKE ?').pluck().get(`${day.slice(0, 7)}-%`)!;
      const limit = this.#settings.get('monthLimit') * MICRO * (isAutomatic ? AUTOMATIC_SHARE : 1);
      if (spent + maxCost > limit) throw new StageError('tidy_month_limit');
      if (userId) {
        // What failed without costs, such as an overload, does not use up anything.
        const calls = this.#db.prepare<[string, string], number>('SELECT count(*) FROM ai_usage WHERE user_id = ? AND day = ? AND cost > 0').pluck().get(userId, day)!;
        if (calls >= this.#settings.get('dayLimit')) throw new StageError('tidy_day_limit');
      }
      const id = randomUUID();
      this.#db
        .prepare(
          `INSERT INTO ai_usage (id, user_id, purpose, model, status, cost, is_estimate, day, created_at)
           VALUES (?, ?, ?, ?, 'running', ?, 1, ?, ?)`,
        )
        .run(id, userId, purpose, model, maxCost, day, new Date(this.#now()).toISOString());
      return id;
    })();
  }

  /** Without `cost` nobody knows it, then the estimate stays. */
  finish(id: string, { error, tokens, cost, milliseconds }: { error?: string; tokens?: Tokens; cost?: number; milliseconds: number }): void {
    this.#db
      .prepare(
        `UPDATE ai_usage SET status = ?, error = ?, input_tokens = ?, output_tokens = ?, milliseconds = ?,
           cost = coalesce(?, cost), is_estimate = ? WHERE id = ?`,
      )
      .run(error ? 'failed' : 'ok', error ?? null, tokens?.input ?? null, tokens?.output ?? null, milliseconds, cost ?? null, cost === undefined ? 1 : 0, id);
  }

  /** The answer arrived and was paid, but could not be used. */
  reject(id: string, error: string): void {
    this.#db.prepare("UPDATE ai_usage SET status = 'failed', error = ? WHERE id = ?").run(error, id);
  }

  /** Calls the last run of the server did not get to finish. */
  closeInterrupted(): void {
    this.#db.prepare("UPDATE ai_usage SET status = 'failed', error = 'interrupted' WHERE status = 'running' AND purpose <> 'trial'").run();
  }

  /** Why the latest call failed, if it did. Tells an admin that the key is no longer good. */
  lastError(): string | null {
    return (
      this.#db
        .prepare<[], string | null>("SELECT error FROM ai_usage WHERE status <> 'running' ORDER BY created_at DESC, rowid DESC LIMIT 1")
        .pluck()
        .get() ?? null
    );
  }

  /** The latest months first, the current one always. Costs in dollars. */
  months(): MonthUsage[] {
    const rows = this.#db
      .prepare<[], { month: string; user_id: string | null; isPainted: number; name: string | null; calls: number; cost: number; hasEstimate: number }>(
        `SELECT substr(day, 1, 7) AS month, user_id, user_id IS NULL AND purpose = 'illustration' AS isPainted, users.name, count(*) AS calls, total(cost) AS cost, max(is_estimate) AS hasEstimate
         FROM ai_usage LEFT JOIN users ON users.id = user_id WHERE cost > 0
         GROUP BY month, user_id, isPainted ORDER BY month DESC, cost DESC, users.name`,
      )
      .all();
    const months = new Map<string, MonthUsage>([[calendar.format(this.#now()).slice(0, 7), { month: '', cost: 0, calls: 0, hasEstimate: false, people: [] }]]);
    for (const { month, user_id: userId, isPainted, name, calls, cost, hasEstimate } of rows) {
      const entry = months.get(month) ?? { month, cost: 0, calls: 0, hasEstimate: false, people: [] };
      months.set(month, entry);
      entry.cost += cost / MICRO;
      entry.calls += calls;
      entry.hasEstimate ||= hasEstimate === 1;
      entry.people.push({ id: userId, name, isPainted: isPainted === 1, calls, cost: cost / MICRO });
    }
    return [...months].map(([month, entry]) => ({ ...entry, month })).slice(0, MONTHS_SHOWN);
  }
}
