import { ECDH, randomUUID } from 'node:crypto';
import type { Database } from 'better-sqlite3';
import { PUSH_LIMITS, type PushMessage, type PushState } from '../../shared/push.ts';
import { LIMITS, isId } from '../../shared/recipe.ts';
import { nameList } from '../../shared/shopping.ts';
import { HttpError } from './errors.ts';
import { requirePushAddress } from './push-address.ts';
import type { Outcome, PushSender, Receiver } from './push-sender.ts';
import type { ListNews, ShoppingLists } from './shopping.ts';
import { RateLimit } from './throttle.ts';
import type { User } from './users.ts';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Long enough to notice a mistake and delete the recipe again. */
export const NEWS_DELAY = 10 * MINUTE;
/** A timer that reports later than this only confuses. */
export const TIMER_GRACE = 10 * MINUTE;
const NIGHT_BEGINS = 21;
const NIGHT_ENDS = 8;

/** Two requests of a phone can overtake each other, but not by more than this. */
const OVERTAKING = MINUTE;
/** Networks are slow. What ends this close to the time that was reported already is the same timer. */
const SAME_END = 30 * SECOND;
const MAX_ATTEMPTS = 6;
/** The longest a timer of Node can wait is 24 days, and clocks get adjusted. */
const LONGEST_SLEEP = HOUR;

const berlin = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin', dateStyle: 'short', timeStyle: 'medium' });
/** What a clock in Germany shows, as if it were UTC. */
const localTime = (time: number) => Date.parse(`${berlin.format(time).replace(' ', 'T')}Z`);

/** During the night the next eight o'clock in Germany, otherwise nothing. */
export function endOfNight(time: number): number | undefined {
  const second = Math.floor(time / SECOND) * SECOND;
  const local = localTime(second);
  const hour = new Date(local).getUTCHours();
  if (hour >= NIGHT_ENDS && hour < NIGHT_BEGINS) return undefined;
  const midnight = Math.floor(local / DAY) * DAY + (hour >= NIGHT_BEGINS ? DAY : 0);
  const morning = midnight + NIGHT_ENDS * HOUR;
  // In the nights when the clocks change, the morning is an hour closer or further away.
  const guess = morning - (local - second);
  return morning - (localTime(guess) - guess);
}

interface DeviceRow extends Receiver {
  id: string;
  session_hash: string;
  user_id: string;
  wants_timers: number;
  wants_recipes: number;
  wants_shopping: number;
  timers_order: number;
}

interface TimerRow {
  device_id: string;
  id: string;
  recipe_id: string;
  title: string;
  step: number;
  text: string;
  due_at: number;
  is_sent: number;
}

interface OutboxRow {
  id: number;
  device_id: string;
  kind: 'timer' | 'recipes' | 'invite' | 'shopping';
  /** What it is about, if that can be over before it goes out. */
  subject: string | null;
  message: string;
  due_at: number;
  expires_at: number;
  attempts: number;
}

interface News {
  id: string;
  title: string;
  author_id: string;
  author: string;
}

export function timerMessage({ id, recipe_id: recipeId, title, step, text }: Pick<TimerRow, 'id' | 'recipe_id' | 'title' | 'step' | 'text'>): PushMessage {
  return { title, body: `Schritt ${step + 1}: Die Zeit ist um (${text}).`, path: `/rezepte/${recipeId}/kochen?schritt=${step + 1}`, tag: `timer-${id}` };
}

const NAMED = 3;
export function newsMessage(news: News[]): PushMessage {
  const named = news.slice(0, NAMED).map(({ title, author }) => `${title} von ${author}`);
  const more = news.length - named.length;
  const [first] = news;
  return {
    title: news.length === 1 ? 'Neues Rezept' : `${news.length} neue Rezepte`,
    body: named.join(', ') + (more > 0 ? ` und ${more === 1 ? 'noch eins' : `${more} weitere`}` : ''),
    path: news.length === 1 ? `/rezepte/${first!.id}` : '/',
    tag: `rezept-${first!.id}`,
  };
}

export const inviteMessage = (id: string, from: string): PushMessage => ({ title: 'Gemeinsam einkaufen', body: `${from} möchte mit dir einkaufen.`, path: '/einkauf', tag: `einladung-${id}` });

/** All of them if they are few. Otherwise the last place says how many more. */
const someOf = (texts: string[], max: number) => nameList(texts.length > max ? [...texts.slice(0, max - 1), `${texts.length - max + 1} weitere`] : texts);

export function shoppingMessage({ entries }: Pick<ListNews, 'entries'>, tag: string): PushMessage {
  // The services take 4 KB for everything together.
  const max = entries.length > 1 ? 3 : 6;
  return { title: 'Einkaufsliste', body: entries.map(({ author, texts }) => `${author} hat ergänzt: ${someOf(texts, max)}`).join('. '), path: '/einkauf', tag };
}

const incomplete = () => new HttpError(400, 'Das kam unvollständig an. Versuch es noch einmal.');
const isKey = (value: unknown, bytes: number): value is string =>
  typeof value === 'string' && /^[\w-]+$/.test(value) && Buffer.from(value, 'base64url').length === bytes;

function readSubscription(value: unknown): Receiver {
  const { endpoint, keys } = Object(value) as Record<string, unknown>;
  const { p256dh, auth } = Object(keys) as Record<string, unknown>;
  const address = requirePushAddress(endpoint);
  if (!isKey(p256dh, 65) || !isKey(auth, 16)) throw incomplete();
  try {
    // 65 bytes alone do not make a point on the curve.
    ECDH.convertKey(p256dh, 'prime256v1', 'base64url');
  } catch {
    throw incomplete();
  }
  return { endpoint: address, p256dh, auth };
}

interface PushOptions {
  db: Database;
  sender: PushSender;
  shopping: ShoppingLists;
  now: () => number;
}

/**
 * Notifications for phones. Everything that has to go out is in the database, so a restart
 * loses nothing. The phone is always the one that belongs to the session.
 */
export class Push {
  readonly #db: Database;
  readonly #sender: PushSender;
  readonly #shopping: ShoppingLists;
  readonly #now: () => number;
  readonly #tests: RateLimit;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #running: Promise<void> | undefined;
  #isStopped = true;

  constructor({ db, sender, shopping, now }: PushOptions) {
    this.#db = db;
    this.#sender = sender;
    this.#shopping = shopping;
    this.#now = now;
    this.#tests = new RateLimit(10, 10 * MINUTE, now);
  }

  state(session: string): PushState {
    const device = this.#device(session);
    return { publicKey: this.#sender.publicKey, device: device ? { timers: device.wants_timers === 1, recipes: device.wants_recipes === 1, shopping: device.wants_shopping === 1 } : null };
  }

  /** Switches on or changes what this phone gets. */
  register(session: string, user: User, input: Record<string, unknown>): void {
    // An app from before 2.5.0 does not know the third switch and must not change it.
    const { timers, recipes, shopping = this.#device(session)?.wants_shopping === 1 } = input;
    if (typeof timers !== 'boolean' || typeof recipes !== 'boolean' || typeof shopping !== 'boolean' || (!timers && !recipes && !shopping)) throw incomplete();
    const { endpoint, p256dh, auth } = readSubscription(input.subscription);
    this.#db.transaction(() => {
      const other = this.#db.prepare<[string, string], DeviceRow>('SELECT * FROM push_devices WHERE endpoint = ? AND session_hash <> ?').get(endpoint, session);
      if (other) {
        // Only the phone itself knows its keys. It may have lost its session, or changed hands.
        if (other.p256dh !== p256dh || other.auth !== auth) throw new HttpError(403, 'Dieses Gerät gehört schon zu einem anderen Konto.');
        this.#remove(other.id);
      }
      this.#db
        .prepare(
          `INSERT INTO push_devices (id, session_hash, user_id, endpoint, p256dh, auth, wants_timers, wants_recipes, wants_shopping, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (session_hash) DO UPDATE SET endpoint = excluded.endpoint, p256dh = excluded.p256dh, auth = excluded.auth,
             wants_timers = excluded.wants_timers, wants_recipes = excluded.wants_recipes, wants_shopping = excluded.wants_shopping`,
        )
        .run(randomUUID(), session, user.id, endpoint, p256dh, auth, Number(timers), Number(recipes), Number(shopping), new Date(this.#now()).toISOString());
      if (!timers) this.#db.prepare('DELETE FROM push_timers WHERE device_id = ?').run(this.#device(session)!.id);
    })();
  }

  unregister(session: string): void {
    this.#db.prepare('DELETE FROM push_devices WHERE session_hash = ?').run(session);
  }

  /** An own new password replaces the session, but the phone stays the same. */
  move(from: string, to: string): void {
    this.#db.prepare('UPDATE push_devices SET session_hash = ? WHERE session_hash = ?').run(to, from);
  }

  /** The phone always sends all timers that should report, so nothing old can be left over. */
  setTimers(session: string, input: Record<string, unknown>): void {
    const { order, timers } = input;
    if (!Number.isSafeInteger(order) || !Array.isArray(timers) || timers.length > PUSH_LIMITS.timers) throw incomplete();
    const now = this.#now();
    const wanted = timers.map((entry) => {
      const { id, recipeId, title, step, text, left } = Object(entry) as Record<string, unknown>;
      const isText = (value: unknown, max: number): value is string => typeof value === 'string' && value.length > 0 && value.length <= max;
      if (!isId(id) || !isId(recipeId) || !isText(title, LIMITS.title) || !isText(text, PUSH_LIMITS.text)) throw incomplete();
      if (!Number.isInteger(step) || (step as number) < 0 || (step as number) >= LIMITS.steps) throw incomplete();
      if (typeof left !== 'number' || !(left >= 0 && left <= PUSH_LIMITS.left)) throw incomplete();
      return { id, recipeId, title, step: step as number, text, dueAt: Math.round(now + left) };
    });
    this.#db.transaction(() => {
      const device = this.#device(session);
      if (!device || device.wants_timers === 0) return;
      const isLate = (order as number) < device.timers_order && device.timers_order - (order as number) < OVERTAKING;
      if (isLate) return;
      this.#db.prepare('UPDATE push_devices SET timers_order = ? WHERE id = ?').run(order, device.id);
      this.#db.prepare('DELETE FROM push_timers WHERE device_id = ? AND is_sent = 0').run(device.id);
      const find = this.#db.prepare<[string, string], TimerRow>('SELECT * FROM push_timers WHERE device_id = ? AND id = ?');
      const add = this.#db.prepare('INSERT OR REPLACE INTO push_timers (device_id, id, recipe_id, title, step, text, due_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
      for (const { id, recipeId, title, step, text, dueAt } of wanted) {
        const sent = find.get(device.id, id);
        if (sent && dueAt - sent.due_at < SAME_END) continue;
        add.run(device.id, id, recipeId, title, step, text, dueAt);
      }
    })();
    this.wake();
  }

  /** "Probe schicken". Too many cost battery, and the services count them. */
  async test(session: string): Promise<void> {
    const device = this.#device(session);
    if (!device) throw new HttpError(409, 'Schalte zuerst oben etwas ein.', { code: 'no_device' });
    this.#tests.hit(device.user_id);
    const outcome = await this.#sender.send(
      device,
      { title: 'Mundwerk', body: 'Das ist eine Probe. Mitteilungen kommen bei dir an.', path: '/konto/mitteilungen', tag: 'probe' },
      { ttl: MINUTE / SECOND, isUrgent: true },
    );
    if (outcome === 'gone') {
      this.#remove(device.id);
      throw new HttpError(409, 'Dieses Gerät ist nicht mehr angemeldet. Schalte die Mitteilungen oben noch einmal ein.', { code: 'no_device' });
    }
    if (outcome !== 'sent') throw new HttpError(502, 'Der Dienst für Mitteilungen antwortet gerade nicht. Versuch es in ein paar Minuten noch einmal.');
  }

  /** Called while the invitation is being saved. What else has to happen waits until it is. */
  addInvite({ id, toUserId, from }: { id: string; toUserId: string; from: string }): void {
    for (const deviceId of this.#shoppers(toUserId)) this.#enqueue(deviceId, 'invite', inviteMessage(id, from), this.#now() + DAY, id);
  }

  start(): void {
    this.#isStopped = false;
    this.wake();
  }

  /** What is on its way may arrive, everything else waits for the next start. */
  async stop(): Promise<void> {
    this.#isStopped = true;
    clearTimeout(this.#timer);
    await this.#running;
  }

  /** Something may be due, or due earlier than before. */
  wake(): void {
    if (this.#isStopped || this.#running) return;
    clearTimeout(this.#timer);
    this.#running = this.#work()
      .catch((error: unknown) => {
        console.error('Notifications failed:', error);
        return LONGEST_SLEEP / 60;
      })
      .then((wait) => {
        this.#running = undefined;
        if (!this.#isStopped) this.#timer = setTimeout(() => this.wake(), wait).unref();
      });
  }

  /** Sends whatever is due and says how long nothing else will be. */
  async #work(): Promise<number> {
    this.#collectTimers();
    this.#collectNews();
    this.#collectShopping();
    const due = this.#db.transaction(() => {
      const rows = this.#db.prepare<[number], OutboxRow>('SELECT * FROM push_outbox WHERE due_at <= ? ORDER BY id').all(this.#now());
      // Gone before the first byte is sent. If the server dies now, one is lost, but none comes twice.
      for (const { id } of rows) this.#db.prepare('DELETE FROM push_outbox WHERE id = ?').run(id);
      return rows;
    })();
    await Promise.all(due.map((row) => this.#deliver(row)));
    return this.#pause();
  }

  #collectTimers(): void {
    const now = this.#now();
    this.#db.transaction(() => {
      for (const timer of this.#db.prepare<[number], TimerRow>('SELECT * FROM push_timers WHERE is_sent = 0 AND due_at <= ?').all(now)) {
        this.#db.prepare('UPDATE push_timers SET is_sent = 1 WHERE device_id = ? AND id = ?').run(timer.device_id, timer.id);
        const expiresAt = timer.due_at + TIMER_GRACE;
        if (now <= expiresAt) this.#enqueue(timer.device_id, 'timer', timerMessage(timer), expiresAt);
      }
      this.#db.prepare('DELETE FROM push_timers WHERE is_sent = 1 AND due_at < ?').run(now - HOUR);
    })();
  }

  #collectNews(): void {
    const now = this.#now();
    this.#db.transaction(() => {
      const oldest = this.#oldestNews();
      if (oldest === null || now < oldest + NEWS_DELAY || endOfNight(now) !== undefined) return;
      // Also those from a moment ago: whoever writes several recipes should not cause several messages.
      const news = this.#db
        .prepare<[], News>(
          `SELECT recipes.id, title, author_id, users.name AS author FROM push_news JOIN recipes ON recipes.id = recipe_id JOIN users ON users.id = author_id
           WHERE deleted_at IS NULL ORDER BY push_news.created_at, recipes.id`,
        )
        .all();
      this.#db.prepare('DELETE FROM push_news').run();
      const devices = this.#db.prepare<[], DeviceRow>('SELECT * FROM push_devices WHERE wants_recipes = 1').all();
      for (const { id, user_id: userId } of devices) {
        const others = news.filter((recipe) => recipe.author_id !== userId);
        if (others.length > 0) this.#enqueue(id, 'recipes', newsMessage(others), now + DAY);
      }
    })();
  }

  #collectShopping(): void {
    const now = this.#now();
    this.#db.transaction(() => {
      const due = this.#shopping.newsDueAt();
      if (due === null || due > now || endOfNight(now) !== undefined) return;
      for (const news of this.#shopping.takeNews()) {
        const message = shoppingMessage(news, `einkauf-${randomUUID()}`);
        for (const deviceId of this.#shoppers(news.userId)) this.#enqueue(deviceId, 'shopping', message, now + DAY, news.listId);
      }
    })();
  }

  readonly #shoppers = (userId: string): string[] => this.#db.prepare<[string], string>('SELECT id FROM push_devices WHERE user_id = ? AND wants_shopping = 1').pluck().all(userId);

  #enqueue(deviceId: string, kind: OutboxRow['kind'], message: PushMessage, expiresAt: number, subject: string | null = null): void {
    this.#db
      .prepare('INSERT INTO push_outbox (device_id, kind, subject, message, due_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(deviceId, kind, subject, JSON.stringify(message), this.#now(), expiresAt);
  }

  async #deliver(row: OutboxRow): Promise<void> {
    const now = this.#now();
    if (now > row.expires_at) return;
    // Another try can fall into the night.
    const morning = row.kind === 'timer' ? undefined : endOfNight(now);
    if (morning !== undefined) return this.#postpone(row, morning, row.attempts);
    // Nobody has opened the app for so long that the session is over.
    const device = this.#db
      .prepare<[string, string], DeviceRow>('SELECT push_devices.* FROM push_devices JOIN sessions ON token_hash = session_hash WHERE id = ? AND expires_at > ?')
      .get(row.device_id, new Date(now).toISOString());
    if (!device) return;
    // Withdrawn, answered, left, or on the screen by now.
    if ((row.kind === 'invite' || row.kind === 'shopping') && !(device.wants_shopping === 1 && this.#shopping.isCurrent(row.kind, row.subject!, device.user_id))) return;
    const outcome = await this.#sender.send(device, JSON.parse(row.message) as PushMessage, { ttl: (row.expires_at - now) / SECOND, isUrgent: row.kind === 'timer' || row.kind === 'invite' });
    this.#settle(row, device, outcome);
  }

  #settle(row: OutboxRow, device: DeviceRow, outcome: Outcome): void {
    if (outcome === 'gone') this.#remove(device.id, device.endpoint);
    if (typeof outcome === 'string') return;
    const attempts = row.attempts + 1;
    const wait = Math.max(outcome.retryAfter, 10 * SECOND * 2 ** row.attempts);
    const next = this.#now() + wait;
    if (attempts < MAX_ATTEMPTS && next <= row.expires_at) this.#postpone(row, next, attempts);
  }

  #postpone({ device_id: deviceId, kind, subject, message, expires_at: expiresAt }: OutboxRow, dueAt: number, attempts: number): void {
    // The phone may have logged out while the request was running.
    this.#db
      .prepare(
        `INSERT INTO push_outbox (device_id, kind, subject, message, due_at, expires_at, attempts)
         SELECT id, ?, ?, ?, ?, ?, ? FROM push_devices WHERE id = ?`,
      )
      .run(kind, subject, message, dueAt, expiresAt, attempts, deviceId);
  }

  #pause(): number {
    const now = this.#now();
    const first = (table: string, where = '') => this.#db.prepare<[], number | null>(`SELECT min(due_at) FROM ${table} ${where}`).pluck().get() ?? null;
    const oldest = this.#oldestNews();
    const news = oldest === null ? null : Math.max(oldest + NEWS_DELAY, now);
    const due = this.#shopping.newsDueAt();
    const shopping = due === null ? null : Math.max(due, now);
    const byDay = [news, shopping].map((time) => (time === null ? null : (endOfNight(time) ?? time)));
    const times = [first('push_timers', 'WHERE is_sent = 0'), first('push_outbox'), ...byDay];
    return Math.min(LONGEST_SLEEP, ...times.flatMap((time) => (time === null ? [] : Math.max(0, time - now))));
  }

  readonly #oldestNews = (): number | null => this.#db.prepare<[], number | null>('SELECT min(created_at) FROM push_news').pluck().get() ?? null;

  readonly #device = (session: string): DeviceRow | undefined =>
    this.#db.prepare<[string], DeviceRow>('SELECT * FROM push_devices WHERE session_hash = ?').get(session);

  /** With an endpoint only if it is still this one, the phone may have got a new one meanwhile. */
  #remove(id: string, endpoint?: string): void {
    if (endpoint === undefined) this.#db.prepare('DELETE FROM push_devices WHERE id = ?').run(id);
    else this.#db.prepare('DELETE FROM push_devices WHERE id = ? AND endpoint = ?').run(id, endpoint);
  }
}
