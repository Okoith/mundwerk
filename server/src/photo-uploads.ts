import type { Database } from 'better-sqlite3';
import { type Request, Router } from 'express';
import { HttpError } from './errors.ts';
import type { Images } from './images.ts';
import type { KeyAccess } from './mcp-keys.ts';
import { RateLimit, addressKey } from './throttle.ts';
import { createToken, hashToken } from './tokens.ts';
import type { User } from './users.ts';

const LIFETIME = 10 * 60 * 1000;
const MAX_OPEN = 10;

const gone = () =>
  new HttpError(404, 'Diese Upload-Adresse gilt nicht (mehr): benutzt, abgelaufen oder widerrufen. Hol mit prepare_photo_upload eine neue.');

/** Addresses under which exactly one photo can be uploaded without a login. */
export class PhotoUploads {
  readonly #db: Database;
  readonly #images: Images;
  readonly #now: () => number;
  /** There is one process, so memory is enough. */
  readonly #running = new Set<string>();

  constructor(db: Database, images: Images, now: () => number) {
    this.#db = db;
    this.#images = images;
    this.#now = now;
  }

  prepare({ keyId, user }: KeyAccess): { secret: string; expiresAt: string } {
    // Not the moment they expire: an upload that began in time may still be running.
    this.#db.prepare('DELETE FROM photo_uploads WHERE expires_at <= ?').run(this.#iso(-LIFETIME));
    const open = this.#db
      .prepare<[string, string], number>(
        'SELECT count(*) FROM photo_uploads JOIN mcp_keys ON mcp_keys.id = key_id WHERE user_id = ? AND expires_at > ?',
      )
      .pluck()
      .get(user.id, this.#iso(0))!;
    if (open >= MAX_OPEN) {
      throw new HttpError(429, `Es sind schon ${MAX_OPEN} Upload-Adressen offen. Benutze zuerst diese oder warte, bis sie nach 10 Minuten ablaufen.`);
    }
    const secret = createToken();
    const expiresAt = this.#iso(LIFETIME);
    this.#db.prepare('INSERT INTO photo_uploads (secret_hash, key_id, expires_at) VALUES (?, ?, ?)').run(hashToken(secret), keyId, expiresAt);
    return { secret, expiresAt };
  }

  /** Whom an open address belongs to. */
  find(secret: string): User | undefined {
    return this.#db
      .prepare<[string, string], User>(`${SELECT_OWNER} AND expires_at > ?`)
      .get(hashToken(secret), this.#iso(0));
  }

  /** Stays open if anything goes wrong. Returns nothing if the connection was lost. */
  async receive(secret: string, user: User, req: Request): Promise<string | undefined> {
    const hash = hashToken(secret);
    if (this.#running.has(hash)) {
      throw new HttpError(409, 'Unter dieser Adresse läuft gerade schon ein Upload. Warte auf dessen Antwort. Für ein weiteres Foto brauchst du eine eigene Adresse.');
    }
    this.#running.add(hash);
    try {
      return await this.#images.add(req, user, () => {
        // The key may have been revoked or the account locked meanwhile.
        if (!this.#db.prepare(SELECT_OWNER).get(hash)) throw gone();
        this.#db.prepare('DELETE FROM photo_uploads WHERE secret_hash = ?').run(hash);
      });
    } finally {
      this.#running.delete(hash);
    }
  }

  #iso(offset: number): string {
    return new Date(this.#now() + offset).toISOString();
  }
}

const SELECT_OWNER = `
  SELECT users.* FROM photo_uploads JOIN mcp_keys ON mcp_keys.id = key_id JOIN users ON users.id = user_id
  WHERE secret_hash = ? AND active = 1 AND must_change_password = 0`;

/** Everything below /mcp-upload. The secret in the address is the only permission. */
export function createPhotoUploadApi(uploads: PhotoUploads, wrongGuesses: RateLimit): Router {
  const router = Router();
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.route('/:secret').all(async (req, res) => {
    const { secret } = req.params;
    const user = uploads.find(secret);
    if (!user) {
      wrongGuesses.hit(addressKey(req.ip ?? ''));
      throw gone();
    }
    if (req.method !== 'POST' && req.method !== 'PUT') {
      res.set('Allow', 'POST, PUT');
      throw new HttpError(405, 'Schick das Foto mit POST, so wie im curl-Befehl.');
    }
    const imageId = await uploads.receive(secret, user, req);
    if (imageId) res.status(201).json({ imageId });
  });
  router.use(() => {
    throw gone();
  });
  return router;
}
