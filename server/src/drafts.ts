import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Database } from 'better-sqlite3';
import type { Request } from 'express';
import {
  DRAFT_DAYS,
  type Draft,
  type DraftKind,
  type DraftResult,
  type DraftStatus,
  type DraftSummary,
  MAX_PAGES,
  MAX_RECORDING_SIZE,
  type SpeechService,
  rawResult,
} from '../../shared/draft.ts';
import { HttpError } from './errors.ts';
import { oneAtATime } from './heavy.ts';
import { PHOTO, convertPhoto } from './images.ts';
import type { Originals } from './originals.ts';
import { draftPhotosPath, recordingsPath, uploadsPath } from './paths.ts';
import { readHead, receive } from './receive.ts';
import type { Settings } from './settings.ts';
import type { ListenProgress } from './speech.ts';
import { describeFailure } from './stage-messages.ts';
import type { User } from './users.ts';

const DAY = 24 * 60 * 60 * 1000;
/** Far more than anyone leaves lying around, but the disk cannot be filled. */
const MAX_OPEN = 30;
/** Some may have been replaced before the reading began. */
const MAX_RECEIVED = 3 * MAX_PAGES;
const TOO_MANY = 'Du hast schon sehr viele offene Entwürfe. Speichere oder verwirf zuerst ein paar davon.';

const RECORDING = {
  maxSize: MAX_RECORDING_SIZE,
  tooLarge: 'Die Aufnahme ist zu groß. Höchstens 10 Minuten gehen.',
  empty: 'Die Aufnahme kam leer an. Versuch es noch einmal.',
};

export interface DraftRow {
  id: string;
  user_id: string;
  kind: DraftKind;
  status: DraftStatus;
  /** Only recordings have these two. */
  service: SpeechService | null;
  audio_file: string | null;
  audio_seconds: number | null;
  transcript: string | null;
  choices: string | null;
  wanted: string | null;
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

/** Recordings and photos, and what became of them. Everyone only gets to their own, admins included. */
export class Drafts {
  readonly #db: Database;
  readonly #dir: string;
  readonly #photos: string;
  readonly #uploads: string;
  readonly #settings: Settings;
  readonly #originals: Originals;
  readonly #now: () => number;
  /** Only worth something while the job runs, so it is not saved. */
  readonly #progress = new Map<string, ListenProgress>();
  /** Told about every job that can start and every one that must stop, see queue.ts. */
  onNew = () => {};
  onRemoved = (_id: string) => {};

  constructor(db: Database, dataDir: string, settings: Settings, originals: Originals, now: () => number) {
    this.#db = db;
    this.#dir = recordingsPath(dataDir);
    this.#photos = draftPhotosPath(dataDir);
    this.#uploads = uploadsPath(dataDir);
    this.#settings = settings;
    this.#originals = originals;
    this.#now = now;
  }

  list(user: User): DraftSummary[] {
    return this.#db
      .prepare<[string], DraftRow>(
        // A recipe with this id means it is saved, only the server stopped before tidying up.
        `SELECT * FROM drafts WHERE user_id = ? AND status <> 'receiving' AND NOT EXISTS (SELECT 1 FROM recipes WHERE recipes.id = drafts.id)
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
      photos: this.#photosOf(id),
      choices: row.status === 'asking' ? this.#choicesOf(row) : [],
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
      this.#checkCount(user);
      fs.mkdirSync(this.#dir, { recursive: true });
      // The file goes first, an entry must never point to nothing.
      fs.renameSync(upload, path.join(this.#dir, id));
      const now = this.#iso();
      this.#db
        .prepare(
          `INSERT INTO drafts (id, user_id, kind, status, service, audio_file, audio_seconds, created_at, updated_at)
           VALUES (?, ?, 'recording', 'uploaded', ?, ?, ?, ?, ?)`,
        )
        .run(id, user.id, this.#settings.get('speechService'), id, seconds, now, now);
    } finally {
      fs.rmSync(upload, { force: true });
    }
    this.onNew();
    return { id, isSaved: false };
  }

  /**
   * Takes in one photo. All ids come from the phone here too. They wait until "begin" says
   * which ones belong together and in which order.
   */
  async addPhoto(req: Request, id: string, photoId: string, user: User): Promise<{ id: string; isSaved: boolean } | undefined> {
    const early = this.#knownPhoto(id, photoId, user);
    fs.mkdirSync(this.#uploads, { recursive: true });
    const upload = path.join(this.#uploads, randomUUID());
    const readable = `${upload}-readable`;
    try {
      if (!(await receive(req, upload, PHOTO))) return undefined;
      if (early) return early;
      return await oneAtATime(async () => {
        if (req.socket.destroyed) return undefined;
        await convertPhoto(upload, readable);
        return this.#db.transaction(() => {
          const known = this.#knownPhoto(id, photoId, user);
          if (known) return known;
          if (this.#db.prepare('SELECT 1 FROM draft_photos WHERE id = ?').get(photoId)) throw notFound();
          if (!this.#row(id)) {
            this.#checkCount(user);
            const now = this.#iso();
            this.#db
              .prepare("INSERT INTO drafts (id, user_id, kind, status, created_at, updated_at) VALUES (?, ?, 'photos', 'receiving', ?, ?)")
              .run(id, user.id, now, now);
          }
          const position = this.#photosOf(id).length;
          if (position >= MAX_RECEIVED) throw new HttpError(400, `Das sind zu viele Fotos. Höchstens ${MAX_PAGES} gehen für ein Rezept.`);
          fs.mkdirSync(this.#photos, { recursive: true });
          // The file goes first, an entry must never point to nothing.
          fs.renameSync(readable, this.#photoFile(photoId));
          this.#db.prepare('INSERT INTO draft_photos (id, draft_id, position) VALUES (?, ?, ?)').run(photoId, id, position);
          return { id, isSaved: false };
        })();
      });
    } finally {
      for (const file of [upload, readable]) fs.rmSync(file, { force: true });
    }
  }

  /** These are all photos of the recipe, in this order. Now it can be read. */
  beginPhotos(id: string, photos: unknown, user: User): { id: string; isSaved: boolean } {
    const known = this.#known(id, user);
    if (!known) throw notFound();
    // Started already, the answer got lost.
    if (known.isSaved || this.#row(id)!.status !== 'receiving') return known;
    const there = this.#photosOf(id);
    if (!Array.isArray(photos) || photos.length === 0 || photos.length > MAX_PAGES || new Set(photos).size !== photos.length) {
      throw new HttpError(400, `Ein Rezept braucht 1 bis ${MAX_PAGES} Fotos.`);
    }
    if (photos.some((photo) => !there.includes(photo as string))) {
      throw new HttpError(409, 'Ein Foto ist noch nicht angekommen. Versuch es noch einmal.', { code: 'photo_missing' });
    }
    const left = there.filter((photo) => !photos.includes(photo));
    this.#db.transaction(() => {
      for (const photo of left) this.#db.prepare('DELETE FROM draft_photos WHERE id = ?').run(photo);
      photos.forEach((photo, position) => this.#db.prepare('UPDATE draft_photos SET position = ? WHERE id = ?').run(position, photo));
      this.#db.prepare("UPDATE drafts SET status = 'uploaded', updated_at = ? WHERE id = ?").run(this.#iso(), id);
    })();
    for (const photo of left) fs.rmSync(this.#photoFile(photo), { force: true });
    this.onNew();
    return known;
  }

  /** Name of the file below the folder of the photos, only for whoever took it. */
  findPhoto(id: string, photoId: string, user: User): string {
    this.#own(id, user);
    if (!this.#photosOf(id).includes(photoId)) throw new HttpError(404, 'Dieses Foto gibt es nicht mehr.');
    return path.basename(this.#photoFile(photoId));
  }

  /** Several recipes were on the photos. This one is meant. */
  choose(id: string, wanted: unknown, user: User): void {
    const row = this.#own(id, user);
    // A second tap.
    if (row.status !== 'asking') return;
    if (typeof wanted !== 'string' || !this.#choicesOf(row).includes(wanted)) throw new HttpError(400, 'Dieses Rezept steht nicht zur Auswahl. Wähl eines aus der Liste.');
    this.#db.prepare("UPDATE drafts SET status = 'structuring', wanted = ?, attempts = 0, updated_at = ? WHERE id = ?").run(wanted, this.#iso(), id);
    this.onNew();
  }

  #checkCount(user: User): void {
    const count = this.#db.prepare<[string], number>('SELECT count(*) FROM drafts WHERE user_id = ?').pluck().get(user.id)!;
    if (count >= MAX_OPEN) throw new HttpError(400, TOO_MANY);
  }

  #photosOf(id: string): string[] {
    return this.#db.prepare<[string], string>('SELECT id FROM draft_photos WHERE draft_id = ? ORDER BY position').pluck().all(id);
  }

  #photoFile(photoId: string): string {
    return path.join(this.#photos, `${photoId}.webp`);
  }

  #choicesOf = (row: DraftRow) => JSON.parse(row.choices ?? '[]') as string[];

  /** Whether this photo has arrived before, or the reading has begun without it. */
  #knownPhoto(id: string, photoId: string, user: User): { id: string; isSaved: boolean } | undefined {
    const known = this.#known(id, user);
    if (!known || known.isSaved) return known;
    return this.#row(id)!.status !== 'receiving' || this.#photosOf(id).includes(photoId) ? known : undefined;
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
      .run(row.transcript ? 'structuring' : 'uploaded', row.kind === 'recording' ? this.#settings.get('speechService') : null, this.#iso(), id);
    this.onNew();
  }

  /** Opens the editor with what was heard, after nobody could make a recipe of it. */
  useText(id: string, user: User): void {
    const row = this.#own(id, user);
    if (row.status === 'ready') return;
    if (row.status !== 'failed' || !row.transcript) throw new HttpError(409, 'Dieser Entwurf ist noch nicht so weit.');
    this.finish(id, rawResult(row.transcript));
  }

  /** Discards a draft with its recording or photos. */
  remove(id: string, user: User): void {
    this.#own(id, user);
    this.#remove(id);
  }

  /**
   * Saves the recipe that came of a draft. After that nobody needs the draft any more, its
   * photos only if someone wants to keep them. All of it happens or nothing.
   */
  save(id: string, keepOriginal: unknown, user: User, saveRecipe: () => void): void {
    const row = this.#row(id);
    if (row?.user_id !== user.id) return saveRecipe();
    const photos = this.#photosOf(id);
    // An older app does not ask. Nothing is thrown away then without anyone knowing.
    if (photos.length > 0 && typeof keepOriginal !== 'boolean') {
      throw new HttpError(400, 'Sag noch, ob das Original am Rezept bleiben soll. Fragt Mundwerk nicht danach, lade unter „Mein Konto“ die neue Version. Deine Eingaben bleiben da.', { code: 'original_undecided' });
    }
    this.#db.transaction(() => {
      saveRecipe();
      const files = photos.map((photo) => ({ id: photo, file: this.#photoFile(photo) }));
      // After a restore the entry may be there without its files. That must not keep anyone from saving.
      if (keepOriginal === true) this.#originals.keep(id, files.filter(({ file }) => fs.existsSync(file)));
      this.#db.prepare('DELETE FROM drafts WHERE id = ?').run(id);
    })();
    this.#forget(id, photos);
  }

  #remove(id: string): void {
    const photos = this.#photosOf(id);
    this.#db.prepare('DELETE FROM drafts WHERE id = ?').run(id);
    this.#forget(id, photos);
  }

  #forget(id: string, photos: string[]): void {
    this.#progress.delete(id);
    this.onRemoved(id);
    fs.rmSync(path.join(this.#dir, id), { force: true });
    for (const photo of photos) fs.rmSync(this.#photoFile(photo), { force: true });
  }

  // From here on for the queue, which works for everyone.

  /** The oldest job that is not finished, also one that a restart has interrupted. */
  next(): DraftRow | undefined {
    return this.#db
      .prepare<[], DraftRow>("SELECT * FROM drafts WHERE status IN ('uploaded', 'transcribing', 'structuring') ORDER BY created_at, id LIMIT 1")
      .get();
  }

  audioPath(row: DraftRow): string {
    return path.join(this.#dir, row.audio_file!);
  }

  photoPaths(row: DraftRow): string[] {
    return this.#photosOf(row.id).map((photo) => this.#photoFile(photo));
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

  /** Several recipes were on the photos. Goes on once someone has said which one is meant. */
  ask(id: string, transcript: string, choices: string[]): void {
    this.#db
      .prepare("UPDATE drafts SET status = 'asking', transcript = ?, choices = ?, error = NULL, attempts = 0, updated_at = ? WHERE id = ?")
      .run(transcript, JSON.stringify(choices), this.#iso(), id);
  }

  finish(id: string, result: DraftResult, transcript?: string): void {
    this.#db
      .prepare("UPDATE drafts SET status = 'ready', transcript = coalesce(?, transcript), payload = ?, error = NULL, attempts = 0, updated_at = ? WHERE id = ?")
      .run(transcript ?? null, JSON.stringify(result), this.#iso(), id);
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
    const photos = new Set(this.#db.prepare<[], string>('SELECT id FROM draft_photos').pluck().all().map((id) => this.#photoFile(id)));
    // Without an entry, for example after a backup was put back. They get the same time.
    for (const dir of [this.#dir, this.#photos]) {
      if (!fs.existsSync(dir)) continue;
      for (const name of fs.readdirSync(dir)) {
        const file = path.join(dir, name);
        if (!this.#row(name) && !photos.has(file) && fs.statSync(file).mtimeMs <= limit) fs.rmSync(file);
      }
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
    // Most messages promise that the recording is still there. After a restore it may not be.
    const files = () => (row.kind === 'photos' ? this.photoPaths(row) : [this.audioPath(row)]);
    const isGone = row.status === 'failed' && !row.transcript && !files().every((file) => fs.existsSync(file));
    const isOpen = ['uploaded', 'transcribing', 'structuring'].includes(row.status);
    return {
      id: row.id,
      kind: row.kind,
      status: row.status,
      isWaiting: isOpen && this.next()?.id !== row.id,
      title: result?.recipe.title ?? '',
      seconds: row.audio_seconds,
      createdAt: row.created_at,
      error: row.status === 'failed' ? describeFailure(isGone ? 'recording_gone' : row.error, row.kind) : null,
    };
  }

  #iso(): string {
    return new Date(this.#now()).toISOString();
  }
}
