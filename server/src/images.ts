import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Database } from 'better-sqlite3';
import { type RequestHandler, type Request, Router } from 'express';
import sharp from 'sharp';
import { MAX_PHOTO_SIZE, UNUSED_IMAGE_DAYS } from '../../shared/recipe.ts';
import { HttpError } from './errors.ts';
import { imagesPath, uploadsPath } from './paths.ts';
import type { User } from './users.ts';

const DAY = 24 * 60 * 60 * 1000;
const FULL_SIZE = 1600;
const SMALL_SIZE = 800;

// Progressive files and other formats have to be unpacked completely, which takes up to
// 240 MB at this size. A plain JPEG is read in a reduced size and stays far below that.
const MAX_PIXELS = 50_000_000;
const MAX_PIXELS_PLAIN_JPEG = 220_000_000;

const FILE_NAME = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}(-klein)?\.webp$/;

// The memory limit of the container matters more than speed, see SPEC.md.
sharp.cache(false);
sharp.concurrency(1);
// Whatever else the library can read is never needed and only a risk.
sharp.block({ operation: ['VipsForeignLoad'] });
sharp.unblock({ operation: ['VipsForeignLoadJpeg', 'VipsForeignLoadPng', 'VipsForeignLoadWebp'] });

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

/** Turns, shrinks and removes everything but the picture itself, above all the location. */
async function convert(file: string): Promise<{ full: Buffer; small: Buffer }> {
  checkType(file);
  try {
    const options = { limitInputPixels: MAX_PIXELS_PLAIN_JPEG, failOn: 'error' } as const;
    const { format, isProgressive, width, height } = await sharp(file, options).metadata();
    if (width * height > MAX_PIXELS && (format !== 'jpeg' || isProgressive)) throw new Error('Too many pixels');
    const inside = { fit: 'inside', withoutEnlargement: true } as const;
    // Without "keepMetadata" the output has none.
    const full = await sharp(file, options)
      .autoOrient()
      .resize(FULL_SIZE, FULL_SIZE, inside)
      .webp({ quality: 80 })
      .toBuffer();
    const small = await sharp(full).resize(SMALL_SIZE, SMALL_SIZE, inside).webp({ quality: 75 }).toBuffer();
    return { full, small };
  } catch {
    throw new HttpError(415, 'Dieses Foto lässt sich nicht lesen. Es ist beschädigt oder viel zu groß. Nimm ein anderes.');
  }
}

/** Keeps the photos of recipes. Files never change once they are saved. */
export class Images {
  readonly #db: Database;
  readonly #dir: string;
  readonly #uploads: string;
  readonly #now: () => number;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(db: Database, dataDir: string, now: () => number) {
    this.#db = db;
    this.#dir = imagesPath(dataDir);
    this.#uploads = uploadsPath(dataDir);
    this.#now = now;
  }

  /** Returns the id of the new image, or nothing if the phone gave up meanwhile. */
  async add(req: Request, user: User): Promise<string | undefined> {
    fs.mkdirSync(this.#uploads, { recursive: true });
    const upload = path.join(this.#uploads, randomUUID());
    try {
      if (!(await receive(req, upload))) return undefined;
      // One at a time, several at once would not fit into the memory.
      const work = this.#queue.then(async () => {
        if (req.socket.destroyed) return undefined;
        return this.#save(await convert(upload), user);
      });
      this.#queue = work.catch(() => {});
      return await work;
    } finally {
      fs.rmSync(upload, { force: true });
    }
  }

  #save({ full, small }: { full: Buffer; small: Buffer }, user: User): string {
    const id = randomUUID();
    const file = `${id}.webp`;
    // The files go first: the backup copies the database before the images and must
    // never find an entry without its file.
    this.#write(smallName(file), small);
    this.#write(file, full);
    const now = new Date(this.#now()).toISOString();
    this.#db
      .prepare("INSERT INTO images (id, file, kind, owner_id, created_at, unused_since) VALUES (?, ?, 'photo', ?, ?, ?)")
      .run(id, file, user.id, now, now);
    return id;
  }

  /** Under its real name only once it is complete. */
  #write(name: string, content: Buffer): void {
    const partial = path.join(this.#uploads, name);
    fs.writeFileSync(partial, content);
    fs.renameSync(partial, path.join(this.#dir, name));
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
