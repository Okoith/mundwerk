import type { AddressInfo } from 'node:net';
import type { TestContext } from 'node:test';
import { createApp } from '../src/app.ts';
import { config } from '../src/config.ts';
import { openDatabase } from '../src/db.ts';
import { hashPassword } from '../src/passwords.ts';
import { type ServiceOptions, createServices } from '../src/services.ts';
import { Users } from '../src/users.ts';
import { tempDir, writeFiles } from './helpers.ts';

export const ORIGIN = 'https://mundwerk.test';
export const PASSWORD = 'suppe-im-topf';
export const DAY = 24 * 60 * 60 * 1000;

// Calculated once, each one takes a third of a second.
const passwordHash = await hashPassword(PASSWORD);

export interface Reply {
  status: number;
  body: any;
  headers: Headers;
}

/** A phone: keeps its cookie and has its own address. */
export interface Phone {
  cookie: string;
  send(method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<Reply>;
}

interface AccountOptions {
  isAdmin?: boolean;
  /** Still has the start password. */
  waiting?: boolean;
}

/** Takes the place of the speech recognition. Tests replace "transcribe" by what they need. */
export const fakeTranscribers = (): ServiceOptions['transcribers'] => ({
  whisper: {
    transcribe: async () => ({ text: 'Vier Eier in die Pfanne schlagen.', duration: 3 }),
    state: async () => 'unloaded',
  },
  elevenlabs: {
    problem: undefined,
    transcribe: async () => ({ text: 'Von ElevenLabs gehört.', duration: 3 }),
  },
});

export const testServices = (options: Pick<ServiceOptions, 'db' | 'dataDir'> & Partial<ServiceOptions>) =>
  createServices({
    transcribers: fakeTranscribers(),
    wordList: 'Olivenöl, Hummus',
    // Without a key nothing can be tidied up. Tests that want to bring their own Claude, see claude-helpers.ts.
    claude: { apiKey: '', model: 'claude-sonnet-5-6' },
    ingredientNames: ['Olivenöl', 'Hummus'],
    pause: 5,
    // No test may reach a phone. Those about notifications bring their own service.
    push: { origin: ORIGIN, post: () => Promise.reject(new Error('no notifications in tests')) },
    ...options,
  });

export async function startApi(t: TestContext, options: Partial<ServiceOptions> = {}) {
  const dataDir = tempDir(t);
  const { db } = openDatabase(dataDir, config.migrationsDir);
  const clientDir = writeFiles(tempDir(t), { 'index.html': '<title>Mundwerk</title>' });
  const clock = { time: Date.UTC(2026, 0, 1) };
  const now = () => clock.time;
  const services = testServices({ db, dataDir, now, ...options });
  services.start();
  const server = createApp({ db, dataDir, clientDir, origin: ORIGIN, now, services }).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    server.closeAllConnections();
    server.close();
    await services.stop();
    db.close();
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  const users = new Users(db);

  function phone(ip = '192.0.2.1'): Phone {
    const device: Phone = {
      cookie: '',
      async send(method, path, body, headers = {}) {
        const response = await fetch(base + path, {
          method,
          headers: {
            // What nginx adds.
            'X-Forwarded-For': ip,
            ...(method === 'GET' ? {} : { Origin: ORIGIN }),
            ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
            Cookie: device.cookie,
            ...headers,
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        const cookie = response.headers.getSetCookie().at(-1);
        if (cookie) device.cookie = cookie.split(';')[0]!;
        const text = await response.text();
        return { status: response.status, body: text ? JSON.parse(text) : undefined, headers: response.headers };
      },
    };
    return device;
  }

  function addUser(name: string, { isAdmin = false, waiting = false }: AccountOptions = {}) {
    const user = users.create(name, passwordHash, isAdmin);
    users.setPassword(user.id, passwordHash, { isStartPassword: waiting });
    // Accounts are made by the real clock, everything else in a test by this one.
    db.prepare('UPDATE shopping_members SET joined_at = ? WHERE user_id = ?').run(new Date(clock.time).toISOString(), user.id);
    return user;
  }

  const login = (device: Phone, name: string, password = PASSWORD) =>
    device.send('POST', '/login', { name, password });

  /** Adds an account and logs it in. */
  async function member(name: string, options?: AccountOptions) {
    const user = addUser(name, options);
    const device = phone();
    await login(device, name);
    return { ...device, id: user.id, device };
  }

  return { url: base.replace(/\/api$/, ''), dataDir, db, clock, services, users, phone, addUser, login, member };
}
