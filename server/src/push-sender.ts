import { encrypt, getVapidHeaders, generateVAPIDKeys, supportedContentEncodings } from 'web-push';
import type { Database } from 'better-sqlite3';
import type { PushMessage } from '../../shared/push.ts';
import { readPushAddress } from './push-address.ts';

const ENCODING = supportedContentEncodings.AES_128_GCM;
/** Docker kills the server ten seconds after asking it to stop. */
const PATIENCE = 8000;
/** Apple asks not to renew it more than once per hour, and refuses it after a day. */
const TOKEN_AGE = 6 * 60 * 60 * 1000;

export interface Receiver {
  endpoint: string;
  p256dh: string;
  auth: string;
}

interface Delivery {
  /** Seconds the service keeps it for a phone that cannot be reached. */
  ttl: number;
  isUrgent: boolean;
}

export type Outcome =
  | 'sent'
  /** The phone does not want any more, or the address was never good. */
  | 'gone'
  /** Certainly not delivered, and worth another try. */
  | { retryAfter: number }
  /** Perhaps delivered, or no better the next time. */
  | 'failed';

export interface PushSenderOptions {
  db: Database;
  /** Who is sending, as an https address. */
  origin: string;
  /** Only set by tests. Takes everything instead of the real services. */
  gateway?: string | undefined;
  post?: typeof fetch;
}

/** Reads the key pair of this server, or makes it at the very first start. */
function loadKeys(db: Database): { publicKey: string; privateKey: string } {
  const read = db.prepare<[], { publicKey: string; privateKey: string }>('SELECT public_key AS publicKey, private_key AS privateKey FROM push_keys');
  const { publicKey, privateKey } = generateVAPIDKeys();
  db.prepare('INSERT INTO push_keys (id, public_key, private_key, created_at) SELECT 1, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM push_keys)').run(
    publicKey,
    privateKey,
    new Date().toISOString(),
  );
  return read.get()!;
}

const CERTAINLY_UNSENT = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH', 'UND_ERR_CONNECT_TIMEOUT']);

/** Encrypts a message and hands it to the service of Apple, Google, Mozilla or Microsoft. */
export class PushSender {
  readonly publicKey: string;
  readonly #privateKey: string;
  readonly #subject: string;
  readonly #gateway: string | undefined;
  readonly #post: typeof fetch;
  readonly #tokens = new Map<string, { header: string; madeAt: number }>();

  constructor({ db, origin, gateway, post = fetch }: PushSenderOptions) {
    ({ publicKey: this.publicKey, privateKey: this.#privateKey } = loadKeys(db));
    this.#subject = origin.startsWith('https:') ? origin : 'https://mundwerk.invalid';
    this.#gateway = gateway;
    this.#post = post;
  }

  async send({ endpoint, p256dh, auth }: Receiver, message: PushMessage, { ttl, isUrgent }: Delivery): Promise<Outcome> {
    const url = readPushAddress(endpoint);
    if (!url) return 'gone';
    let body: Uint8Array<ArrayBuffer>;
    try {
      body = new Uint8Array(encrypt(p256dh, auth, JSON.stringify(message), ENCODING).cipherText);
    } catch {
      return 'gone';
    }
    try {
      const response = await this.#post(this.#gateway ?? url, {
        method: 'POST',
        // Somebody else's server could otherwise send this one to any address after all.
        redirect: 'manual',
        signal: AbortSignal.timeout(PATIENCE),
        headers: {
          Authorization: this.#authorize(url.origin),
          'Content-Type': 'application/octet-stream',
          'Content-Encoding': ENCODING,
          TTL: String(Math.max(1, Math.round(ttl))),
          Urgency: isUrgent ? 'high' : 'normal',
          ...(this.#gateway ? { 'X-Endpoint': url.href, 'X-Message': encodeURIComponent(JSON.stringify(message)) } : {}),
        },
        body,
      });
      await response.body?.cancel();
      return this.#judge(url, response);
    } catch (error) {
      const code = ((error as Error).cause as { code?: string } | undefined)?.code ?? (error as Error).name;
      // The address stays out of the log, whoever knows it is halfway to sending something.
      console.error(`Notification not sent, ${url.hostname}: ${code}`);
      return CERTAINLY_UNSENT.has(code) ? { retryAfter: 0 } : 'failed';
    }
  }

  #judge({ hostname }: URL, { status, ok, headers }: Response): Outcome {
    if (ok) return 'sent';
    if (status === 404 || status === 410) return 'gone';
    console.error(`Notification refused, ${hostname}: ${status}`);
    return status === 429 || status >= 500 ? { retryAfter: Number(headers.get('Retry-After')) * 1000 || 0 } : 'failed';
  }

  #authorize(audience: string): string {
    const known = this.#tokens.get(audience);
    // By the real clock, the services compare it with theirs.
    if (known && Date.now() - known.madeAt < TOKEN_AGE) return known.header;
    const { Authorization: header } = getVapidHeaders(audience, this.#subject, this.publicKey, this.#privateKey, ENCODING) as { Authorization: string };
    this.#tokens.set(audience, { header, madeAt: Date.now() });
    return header;
  }
}
