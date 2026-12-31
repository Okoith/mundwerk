import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Database } from 'better-sqlite3';
import type { Request } from 'express';
import {
  DRAFT_DAYS,
  type Draft,
  type DraftResult,
  type DraftStatus,
  type DraftSummary,
  MAX_RECORDING_SIZE,
  type SpeechService,
  textToRecipe,
} from '../../shared/draft.ts';
import { HttpError } from './errors.ts';
import { recordingsPath, uploadsPath } from './paths.ts';
import { readHead, receive } from './receive.ts';
import type { Settings } from './settings.ts';
import type { ListenProgress } from './speech.ts';
import type { User } from './users.ts';

const DAY = 24 * 60 * 60 * 1000;
/** Far more than anyone leaves lying around, but the disk cannot be filled. */
const MAX_OPEN = 30;

const RECORDING = {
  maxSize: MAX_RECORDING_SIZE,
  tooLarge: 'Die Aufnahme ist zu groß. Höchstens 10 Minuten gehen.',
  empty: 'Die Aufnahme kam leer an. Versuch es noch einmal.',
};

const STILL_THERE = 'Deine Aufnahme ist noch da.';
const MESSAGES: Record<string, string> = {
  listening_unavailable: `Die Spracherkennung antwortet gerade nicht. ${STILL_THERE} Versuch es in ein paar Minuten noch einmal.`,
  listening_died: `Beim Zuhören ist die Spracherkennung ausgefallen. ${STILL_THERE} Versuch es noch einmal.`,
  listening_failed: `Das Zuhören hat nicht geklappt. ${STILL_THERE} Versuch es noch einmal.`,
  recording_unreadable: 'Diese Aufnahme lässt sich nicht lesen. Verwirf sie und erzähl das Rezept noch einmal.',
  recording_too_long: 'Die Aufnahme ist zu lang. Höchstens 10 Minuten gehen. Verwirf sie und erzähl das Rezept in zwei Teilen.',
  recording_gone: 'Die Aufnahme gibt es nicht mehr, weil Mundwerk auf einen früheren Stand zurückgesetzt wurde. Verwirf den Entwurf und erzähl das Rezept noch einmal.',
  nothing_heard: 'In der Aufnahme war nichts zu verstehen. Versuch es noch einmal oder verwirf sie und sprich näher am Handy.',
  service_key_missing: `Für ElevenLabs fehlt der Schlüssel auf dem Server. ${STILL_THERE} Sag in der Familie Bescheid, wer Mundwerk verwaltet.`,
  service_key_invalid: `ElevenLabs nimmt den Schlüssel nicht an. ${STILL_THERE} Sag in der Familie Bescheid, wer Mundwerk verwaltet.`,
  service_unavailable: `ElevenLabs antwortet gerade nicht. ${STILL_THERE} Versuch es in ein paar Minuten noch einmal.`,
  interrupted: `Das wurde mehrmals unterbrochen. ${STILL_THERE} Versuch es noch einmal.`,
};
const UNKNOWN = `Da ist etwas schiefgegangen. ${STILL_THERE} Versuch es noch einmal.`;

export interface DraftRow {
  id: string;
  user_id: string;
  status: DraftStatus;
  service: SpeechService;
  audio_file: string;
  audio_seconds: number | null;
  transcript: string | null;
  payload: string | null;
  error: string | null;
  attempts: number;
  created_at: string;
  updated_at: string;
}

const notFound = () => new HttpError(404, 'Diesen Entwurf gibt es nicht mehr.', { code: 'draft_gone' });

/** Safari records as MP4, everyone else as WebM. A file name can say anything. */
function checkType(file: string): void {
  const head = readHead(file);
  if (head.slice(4, 8) === 'ftyp' || head.startsWith('\x1a\x45\xdf\xa3')) return;
  throw new HttpError(415, 'Diese Datei ist keine Aufnahme aus Mundwerk.');
}

/** Recordings and what became of them. Everyone only gets to their own, admins included. */
export class Drafts {
  readonly #db: Database;
  readonly #dir: string;
  readonly #uploads: string;
  readonly #settings: Settings;
  readonly #now: () => number;
  /** Only worth something while the job runs, so it is not saved. */
  readonly #progress = new Map<string, ListenProgress>();
  /** Told about every job that can start and every one that must stop, see queue.ts. */
  onNew = () => {};
  onRemoved = (_id: string) => {};

  constructor(db: Database, dataDir: string, settings: Settings, now: () => number) {
    this.#db = db;
    this.#dir = recordingsPath(dataDir);
    this.#uploads = uploadsPath(dataDir);
    this.#settings = settings;
    this.#now = now;
  }

  list(user: User): DraftSummary[] {
    return this.#db
      .prepare<[string], DraftRow>(
        // A recipe with this id means it is saved, only the server stopped before tidying up.
        `SELECT * FROM drafts WHERE user_id = ? AND NOT EXISTS (SELECT 1 FROM recipes WHERE recipes.id = drafts.id)
         ORDER BY created_at DESC, id`,
      )
      .all(user.id)
      .map((row) => this.#summarize(row));
  }

  get(id: string, user: User): Draft {
    const row = this.#own(id, user);
    const progress = this.#progress.get(id);
    const share = progress && progress.duration > 0 ? Math.min(progress.done / progress.duration, 1) : 0;
    return {
      ...this.#summarize(row),
      transcript: row.transcript,
      progress:
        row.status === 'transcribing' && progress
          ? { share, remainingSeconds: share > 0 && progress.elapsed > 0 ? (progress.elapsed * (1 - share)) / share : null }
          : null,
      result: row.status === 'ready' && row.payload ? (JSON.parse(row.payload) as DraftResult) : null,
    };
  }

  /**
   * Takes in a recording. The id comes from the phone: if the answer gets lost, it sends
   * the same again and nothing arises twice. Returns nothing if the phone gave up.
   */
  async add(req: Request, id: string, seconds: number | null, user: User): Promise<{ id: string; isSaved: boolean } | undefined> {
    const early = this.#known(id, user);
    fs.mkdirSync(this.#uploads, { recursive: true });
    const upload = path.join(this.#uploads, randomUUID());
    try {
      if (!(await receive(req, upload, RECORDING))) return undefined;
      const known = early ?? this.#known(id, user);
      if (known) return known;
      checkType(upload);
      if (this.list(user).length >= MAX_OPEN) {
        throw new HttpError(400, 'Du hast schon sehr viele offene Entwürfe. Speichere oder verwirf zuerst ein paar davon.');
      }
      fs.mkdirSync(this.#dir, { recursive: true });
      // The file goes first, an entry must never point to nothing.
      fs.renameSync(upload, path.join(this.#dir, id));
      const now = this.#iso();
      this.#db
        .prepare(
          `INSERT INTO drafts (id, user_id, status, service, audio_file, audio_seconds, created_at, updated_at)
           VALUES (?, ?, 'uploaded', ?, ?, ?, ?, ?)`,
        )
        .run(id, user.id, this.#settings.get('speechService'), id, seconds, now, now);
    } finally {
      fs.rmSync(upload, { force: true });
    }
    this.onNew();
    return { id, isSaved: false };
  }

  /** Whether this recording has arrived before. */
  #known(id: string, user: User): { id: string; isSaved: boolean } | undefined {
    const owner = this.#db.prepare<[string], string>('SELECT user_id FROM drafts WHERE id = ?').pluck().get(id);
    const author = this.#db.prepare<[string], string>('SELECT author_id FROM recipes WHERE id = ?').pluck().get(id);
    if (owner === undefined && author === undefined) return undefined;
    if ((author ?? owner) !== user.id) throw notFound();
    return { id, isSaved: author !== undefined };
  }

  /** Goes on where it stopped: what was heard once is not listened to again. */
  retry(id: string, user: User): void {
    const row = this.#own(id, user);
    // A second tap, or it runs again already.
    if (row.status !== 'failed') return;
    this.#db
      .prepare("UPDATE drafts SET status = ?, service = ?, error = NULL, attempts = 0, updated_at = ? WHERE id = ? AND status = 'failed'")
      .run(row.transcript ? 'structuring' : 'uploaded', this.#settings.get('speechService'), this.#iso(), id);
    this.onNew();
  }

  /** Opens the editor with what was heard, after nobody could make a recipe of it. */
  useText(id: string, user: User): void {
    const row = this.#own(id, user);
    if (row.status === 'ready') return;
    if (row.status !== 'failed' || !row.transcript) throw new HttpError(409, 'Dieser Entwurf ist noch nicht so weit.');
    this.finish(id, { recipe: textToRecipe(row.transcript) });
  }

  /** Discards a draft with its recording. */
  remove(id: string, user: User): void {
    this.#own(id, user);
    this.#remove(id);
  }

  /** The recipe is saved, nobody needs the draft any more. */
  saved(id: string, user: User): void {
    if (this.#row(id)?.user_id === user.id) this.#remove(id);
  }

  #remove(id: string): void {
    this.#db.prepare('DELETE FROM drafts WHERE id = ?').run(id);
    this.#progress.delete(id);
    this.onRemoved(id);
    fs.rmSync(path.join(this.#dir, id), { force: true });
  }

  // From here on for the queue, which works for everyone.

  /** The oldest job that is not finished, also one that a restart has interrupted. */
  next(): DraftRow | undefined {
    return this.#db
      .prepare<[], DraftRow>("SELECT * FROM drafts WHERE status IN ('uploaded', 'transcribing', 'structuring') ORDER BY created_at, id LIMIT 1")
      .get();
  }

  audioPath(row: DraftRow): string {
    return path.join(this.#dir, row.audio_file);
  }

  /** Noted before the work begins. Returns how often this stage has been started. */
  begin(id: string, status: 'transcribing' | 'structuring'): number {
    return this.#db
      .prepare<[string, string, string], number>('UPDATE drafts SET status = ?, attempts = attempts + 1, updated_at = ? WHERE id = ? RETURNING attempts')
      .pluck()
      .get(status, this.#iso(), id)!;
  }

  setProgress(id: string, progress: ListenProgress): void {
    this.#progress.set(id, progress);
  }

  setTranscript(id: string, transcript: string): void {
    this.#progress.delete(id);
    this.#db
      .prepare("UPDATE drafts SET status = 'structuring', transcript = ?, attempts = 0, updated_at = ? WHERE id = ?")
      .run(transcript, this.#iso(), id);
  }

  finish(id: string, result: DraftResult): void {
    this.#db
      .prepare("UPDATE drafts SET status = 'ready', payload = ?, error = NULL, attempts = 0, updated_at = ? WHERE id = ?")
      .run(JSON.stringify(result), this.#iso(), id);
  }

  fail(id: string, error: string): void {
    this.#progress.delete(id);
    this.#db.prepare("UPDATE drafts SET status = 'failed', error = ?, updated_at = ? WHERE id = ?").run(error, this.#iso(), id);
  }

  /** Removes what nobody came back to for 30 days. Returns how many. */
  cleanUp(): number {
    const limit = this.#now() - DRAFT_DAYS * DAY;
    const ids = this.#db
      .prepare<[string], string>('SELECT id FROM drafts WHERE updated_at <= ? OR EXISTS (SELECT 1 FROM recipes WHERE recipes.id = drafts.id)')
      .pluck()
      .all(new Date(limit).toISOString());
    for (const id of ids) this.#remove(id);
    if (!fs.existsSync(this.#dir)) return ids.length;
    // Without an entry, for example after a backup was put back. They get the same time.
    for (const name of fs.readdirSync(this.#dir)) {
      const file = path.join(this.#dir, name);
      if (!this.#row(name) && fs.statSync(file).mtimeMs <= limit) fs.rmSync(file);
    }
    return ids.length;
  }

  #row(id: string): DraftRow | undefined {
    return this.#db.prepare<[string], DraftRow>('SELECT * FROM drafts WHERE id = ?').get(id);
  }

  #own(id: string, user: User): DraftRow {
    const row = this.#row(id);
    // The same answer for the drafts of others, they are nobody's business.
    if (row?.user_id !== user.id) throw notFound();
    return row;
  }

  #summarize(row: DraftRow): DraftSummary {
    const result = row.payload ? (JSON.parse(row.payload) as DraftResult) : undefined;
    const isOpen = ['uploaded', 'transcribing', 'structuring'].includes(row.status);
    return {
      id: row.id,
      status: row.status,
      isWaiting: isOpen && this.next()?.id !== row.id,
      title: result?.recipe.title ?? '',
      seconds: row.audio_seconds,
      createdAt: row.created_at,
      error: row.status === 'failed' ? (MESSAGES[row.error ?? ''] ?? UNKNOWN) : null,
    };
  }

  #iso(): string {
    return new Date(this.#now()).toISOString();
  }
}
