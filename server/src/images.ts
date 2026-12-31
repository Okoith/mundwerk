import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { Database } from 'better-sqlite3';
import { type RequestHandler, type Request, Router } from 'express';
import { MAX_PHOTO_SIZE, UNUSED_IMAGE_DAYS } from '../../shared/recipe.ts';
import { HttpError } from './errors.ts';
import { oneAtATime } from './heavy.ts';
import { imagesPath, uploadsPath } from './paths.ts';
import type { User } from './users.ts';

const DAY = 24 * 60 * 60 * 1000;

const FILE_NAME = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}(-klein)?\.webp$/;

/** Exit code of the converter. Anything else is a fault of the server. */
const UNREADABLE = 3;
const CONVERTER = path.join(import.meta.dirname, 'convert-photo.ts');
const run = promisify(execFile);

const smallName = (file: string) => file.replace(/\.webp$/, '-klein.webp');

/** Looks at the content, a file name can say anything. */
function checkType(file: string): void {
  const head = Buffer.alloc(12);
  const descriptor = fs.openSync(file, 'r');
  try {
    fs.readSync(descriptor, head, 0, head.length, 0);
  } finally {
    fs.closeSync(descriptor);
  }
  const text = head.toString('latin1');
  if (text.startsWith('\xff\xd8\xff') || text.startsWith('\x89PNG\r\n\x1a\n') || /^RIFF.{4}WEBP$/s.test(text)) return;
  if (text.slice(4, 8) === 'ftyp') {
    throw new HttpError(415, 'Dieses Foto ist im Format HEIC, das geht hier nicht. Stell die Kamera auf JPG oder nimm ein anderes Foto.');
  }
  throw new HttpError(415, 'Diese Datei ist kein Foto. Es gehen JPG, PNG und WebP.');
}

/**
 * Turns, shrinks and removes everything but the picture itself, above all the location.
 * In a process of its own: that one gives back all of its memory. Inside the server it
 * would stay in pieces and grow with every photo until the limit of the container.
 */
async function convert(source: string, full: string, small: string): Promise<void> {
  checkType(source);
  try {
    await run(process.execPath, [CONVERTER, source, full, small], { timeout: 60_000, killSignal: 'SIGKILL' });
  } catch (error) {
    const { code } = error as { code?: unknown };
    if (code === UNREADABLE) {
      throw new HttpError(415, 'Dieses Foto lässt sich nicht lesen. Es ist beschädigt oder viel zu groß. Nimm ein anderes.');
    }
    throw error;
  }
}

/** Keeps the photos of recipes. Files never change once they are saved. */
export class Images {
  readonly #db: Database;
  readonly #dir: string;
  readonly #uploads: string;
  readonly #now: () => number;

  constructor(db: Database, dataDir: string, now: () => number) {
    this.#db = db;
    this.#dir = imagesPath(dataDir);
    this.#uploads = uploadsPath(dataDir);
    this.#now = now;
  }

  /**
   * Returns the id of the new image, or nothing if the phone gave up meanwhile. Working on
   * a photo takes a while, so "confirm" can check the permission again right before saving.
   */
  async add(req: Request, user: User, confirm = () => {}): Promise<string | undefined> {
    fs.mkdirSync(this.#uploads, { recursive: true });
    const upload = path.join(this.#uploads, randomUUID());
    const [full, small] = [`${upload}-full`, `${upload}-small`];
    try {
      if (!(await receive(req, upload))) return undefined;
      return await oneAtATime(async () => {
        if (req.socket.destroyed) return undefined;
        await convert(upload, full, small);
        return this.#db.transaction(() => {
          confirm();
          return this.#save(full, small, user);
        })();
      });
    } finally {
      for (const file of [upload, full, small]) fs.rmSync(file, { force: true });
    }
  }

  #save(full: string, small: string, user: User): string {
    const id = randomUUID();
    const file = `${id}.webp`;
    // The files go first: the backup copies the database before the images and must
    // never find an entry without its file.
    fs.renameSync(small, path.join(this.#dir, smallName(file)));
    fs.renameSync(full, path.join(this.#dir, file));
    const now = new Date(this.#now()).toISOString();
    this.#db
      .prepare("INSERT INTO images (id, file, kind, owner_id, created_at, unused_since) VALUES (?, ?, 'photo', ?, ?, ?)")
      .run(id, file, user.id, now, now);
    return id;
  }

  /** Left behind by a crash. Only before the server accepts uploads. */
  clearUploads(): void {
    fs.rmSync(this.#uploads, { recursive: true, force: true });
  }

  /** Deletes what no recipe has had for 30 days. Recipes in the trash count. Returns how many. */
  cleanUp(): number {
    const now = this.#now();
    const files = this.#db.transaction(() => {
      const used = `SELECT cover_image_id FROM recipes WHERE cover_image_id IS NOT NULL
                    UNION SELECT image_id FROM steps WHERE image_id IS NOT NULL`;
      this.#db.prepare(`UPDATE images SET unused_since = NULL WHERE unused_since IS NOT NULL AND id IN (${used})`).run();
      this.#db
        .prepare(`UPDATE images SET unused_since = ? WHERE unused_since IS NULL AND id NOT IN (${used})`)
        .run(new Date(now).toISOString());
      return this.#db
        .prepare<[string], string>('DELETE FROM images WHERE unused_since <= ? RETURNING file')
        .pluck()
        .all(new Date(now - UNUSED_IMAGE_DAYS * DAY).toISOString());
    })();
    for (const file of files) this.#remove(file);
    this.#removeStrays(now);
    return files.length;
  }

  #remove(file: string): void {
    for (const name of [file, smallName(file)]) fs.rmSync(path.join(this.#dir, name), { force: true });
  }

  /** Files without an entry, after a crash at the wrong moment. The newest may still get theirs. */
  #removeStrays(now: number): void {
    const known = new Set(this.#db.prepare<[], string>('SELECT file FROM images').pluck().all());
    for (const name of fs.readdirSync(this.#dir)) {
      if (!FILE_NAME.test(name) || known.has(name.replace('-klein.webp', '.webp'))) continue;
      const file = path.join(this.#dir, name);
      if (fs.statSync(file).mtimeMs < now - DAY) fs.rmSync(file);
    }
  }
}

/** Writes the body to disk, so that waiting photos take no memory. False if it was cut off. */
async function receive(req: Request, file: string): Promise<boolean> {
  let size = 0;
  const handle = await fs.promises.open(file, 'wx');
  try {
    // Reads on after the limit, otherwise the answer would not arrive. Not forever though.
    for await (const chunk of req as AsyncIterable<Buffer>) {
      size += chunk.length;
      if (size <= MAX_PHOTO_SIZE) await handle.writeFile(chunk);
      else if (size > 2 * MAX_PHOTO_SIZE) break;
    }
  } catch (error) {
    if (!req.complete) return false;
    throw error;
  } finally {
    await handle.close();
  }
  if (size > MAX_PHOTO_SIZE) throw new HttpError(413, 'Das Foto ist zu groß. Höchstens 15 MB gehen.');
  if (size === 0) throw new HttpError(400, 'Das Foto kam leer an. Versuch es noch einmal.');
  return true;
}

/** Delivers the files below /media. */
export function createMedia(dataDir: string, requireAccount: RequestHandler): Router {
  const media = Router();
  media.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  media.use(requireAccount);
  media.get('/:file', (req, res, next) => {
    const { file } = req.params;
    if (!FILE_NAME.test(file)) return next();
    const headers = { 'Cache-Control': 'private, max-age=31536000, immutable' };
    res.sendFile(file, { root: imagesPath(dataDir), cacheControl: false, headers }, (error) => {
      // Cut off by the phone while sending needs no answer.
      if (!error || res.headersSent) return;
      res.set('Cache-Control', 'no-store');
      next((error as { status?: number }).status === 404 ? undefined : error);
    });
  });
  media.use(() => {
    throw new HttpError(404, 'Dieses Foto gibt es nicht mehr.');
  });
  return media;
}
