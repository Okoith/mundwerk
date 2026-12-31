import type { Database } from 'better-sqlite3';
import type { SpeechService } from '../../shared/draft.ts';
import type { User } from './users.ts';

interface Values {
  /** Recordings leave the server only after an admin has said so. */
  speechService: SpeechService;
  /** Whether Whisper gets daten/whisper-kurzliste.txt. */
  useWordList: boolean;
  /** Dollars for Claude in a month, for everyone together. */
  monthLimit: number;
  /** Calls of Claude per person and day. */
  dayLimit: number;
  /** "Bilder automatisch malen". Off until an admin has seen the trial, see SPEC.md. */
  paintAutomatically: boolean;
}

const DEFAULTS: Values = { speechService: 'whisper', useWordList: true, monthLimit: 8, dayLimit: 20, paintAutomatically: false };

/** What admins can change while the app is running. */
export class Settings {
  readonly #db: Database;
  readonly #now: () => number;

  constructor(db: Database, now: () => number) {
    this.#db = db;
    this.#now = now;
  }

  get<K extends keyof Values>(key: K): Values[K] {
    const value = this.#db.prepare<[string], string>('SELECT value FROM settings WHERE key = ?').pluck().get(key);
    return value === undefined ? DEFAULTS[key] : (JSON.parse(value) as Values[K]);
  }

  set<K extends keyof Values>(key: K, value: Values[K], user: User): void {
    this.#db
      .prepare(
        `INSERT INTO settings (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
      )
      .run(key, JSON.stringify(value), user.id, new Date(this.#now()).toISOString());
  }
}
