import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, randomUUID, verify } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { type TestContext, test } from 'node:test';
import { config } from '../src/config.ts';
import { openDatabase } from '../src/db.ts';
import { readPushAddress } from '../src/push-address.ts';
import { PushSender } from '../src/push-sender.ts';
import { endOfNight, newsMessage } from '../src/push.ts';
import type { PushMessage } from '../../shared/push.ts';
import { ORIGIN, type Phone, startApi, testServices } from './api-helpers.ts';
import { tempDir } from './helpers.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** Noon in Germany. */
const NOON = Date.UTC(2026, 0, 5, 11);

/** The part of a browser that receives: has its own keys and can read what was sent to it. */
function createReceiver(host = 'fcm.googleapis.com') {
  const curve = createECDH('prime256v1');
  const publicKey = curve.generateKeys();
  const secret = randomBytes(16);
  const endpoint = `https://${host}/wp/${randomUUID()}`;
  return {
    endpoint,
    subscription: { endpoint, keys: { p256dh: publicKey.toString('base64url'), auth: secret.toString('base64url') } },
    /** RFC 8291 and RFC 8188 from the side of the browser, without the library that encrypts. */
    read(body: Uint8Array): PushMessage {
      const data = Buffer.from(body);
      const [salt, sender, content] = [data.subarray(0, 16), data.subarray(21, 21 + data[20]!), data.subarray(21 + data[20]!)];
      const info = Buffer.concat([Buffer.from('WebPush: info\0'), publicKey, sender]);
      const input = Buffer.from(hkdfSync('sha256', curve.computeSecret(sender), secret, info, 32));
      const derive = (label: string, length: number) => Buffer.from(hkdfSync('sha256', input, salt, Buffer.from(`Content-Encoding: ${label}\0`), length));
      const cipher = createDecipheriv('aes-128-gcm', derive('aes128gcm', 16), derive('nonce', 12));
      cipher.setAuthTag(content.subarray(-16));
      const text = Buffer.concat([cipher.update(content.subarray(0, -16)), cipher.final()]).toString();
      return JSON.parse(text.slice(0, text.lastIndexOf('}') + 1)) as PushMessage;
    },
  };
}

interface Request {
  endpoint: string;
  headers: Record<string, string>;
  body: Uint8Array;
  redirect: string | undefined;
}

/** Takes the place of Apple and Google. Nothing leaves this computer. */
function createServiceDouble() {
  const requests: Request[] = [];
  const double = {
    requests,
    answer: (_endpoint: string): Response | Promise<Response> => new Response(null, { status: 201 }),
    post: (async (url: URL, init: RequestInit) => {
      requests.push({ endpoint: String(url), headers: init.headers as Record<string, string>, body: init.body as Uint8Array, redirect: init.redirect });
      return double.answer(String(url));
    }) as unknown as typeof fetch,
  };
  return double;
}

async function start(t: TestContext) {
  const service = createServiceDouble();
  const api = await startApi(t, { push: { origin: ORIGIN, post: service.post } });
  api.clock.time = NOON;
  const { push } = api.services;
  /** Lets time pass. The own timer of the server goes by the real clock, so it is called here. */
  const pass = async (time: number) => {
    api.clock.time += time;
    push.wake();
    await settle();
  };
  /** Until nothing is on its way any more. */
  const settle = async () => {
    for (let round = 0; round < 5; round += 1) await new Promise((resolve) => setImmediate(resolve));
    await push.stop();
    push.start();
    await push.stop();
    push.start();
  };
  async function subscriber(name: string, wishes = { timers: true, recipes: true }, options = {}) {
    const person = await api.member(name, options);
    const receiver = createReceiver();
    const { status } = await person.device.send('PUT', '/push/device', { subscription: receiver.subscription, ...wishes });
    assert.equal(status, 200);
    const received = () => service.requests.filter(({ endpoint }) => endpoint === receiver.endpoint).map(({ body }) => receiver.read(body));
    return { ...person, receiver, received };
  }
  const write = async (phone: Phone, title: string, id = randomUUID()) => {
    const recipe = { title, description: '', minutes: null, basePortions: 4, tags: [], coverImageId: null, ingredients: [], steps: [{ text: 'Rühren.', imageId: null, ingredients: [] }] };
    const { status, body } = await phone.send('PUT', `/recipes/${id}`, { baseVersion: null, recipe });
    assert.equal(status, 200);
    return { id, updatedAt: body.updatedAt as string, recipe };
  };
  return { ...api, service, pass, settle, subscriber, write };
}

const timer = (changes = {}) => ({ id: randomUUID(), recipeId: randomUUID(), title: 'Mondsuppe', step: 2, text: '10 Minuten', left: 10 * MINUTE, ...changes });
let order = 0;
const report = (phone: Phone, ...timers: object[]) => phone.send('PUT', '/push/timers', { order: (order += 1), timers });

test('only addresses of the known services are allowed', () => {
  for (const good of [
    'https://web.push.apple.com/QFz1',
    'https://fcm.googleapis.com/fcm/send/abc:def',
    'https://FCM.googleapis.com:443/wp/abc',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://wns2-db5p.notify.windows.com/w/?token=abc',
  ]) {
    assert.ok(readPushAddress(good), good);
  }
  for (const bad of [
    // This server and its network.
    'https://localhost/', 'https://localhost:3001/api', 'https://127.0.0.1/', 'https://2130706433/', 'https://0x7f.1/', 'https://[::1]/', 'https://[::ffff:127.0.0.1]/',
    'https://10.0.0.1/', 'https://172.17.0.1/', 'https://192.168.1.1/', 'https://169.254.169.254/latest/meta-data', 'https://whisper:8000/', 'https://app/',
    // Others, and names that only look alike.
    'https://example.com/', 'https://googleapis.com/', 'https://storage.googleapis.com/', 'https://evilfcm.googleapis.com/', 'https://fcm.googleapis.com.example.com/',
    'https://fcm-googleapis.com/', 'https://evilpush.apple.com/', 'https://push.apple.com.example.com/', 'https://web.push.apple.com.evil.example/', 'https://notify.windows.com.example.com/',
    'https://evilnotify.windows.com/', 'https://push.services.mozilla.com.example.com/', 'https://fcm.googleapis.com./', 'https://fcm.googleapis.cоm/', 'https://example.com/fcm.googleapis.com',
    'https://example.com#.push.apple.com', 'https://example.com?x=.notify.windows.com', 'https://example.com\\.push.apple.com/',
    // Right name, wrong way.
    'http://fcm.googleapis.com/x', 'ftp://fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'https://fcm.googleapis.com@example.com/', 'https://user:word@fcm.googleapis.com/',
    `https://fcm.googleapis.com/${'x'.repeat(2000)}`, '', 'fcm.googleapis.com', '//fcm.googleapis.com/x', undefined, null, 7, {}, ['https://fcm.googleapis.com/x'],
  ]) {
    assert.equal(readPushAddress(bad), undefined, String(bad));
  }
});

test('the server refuses to register any other address, and never calls one', async (t) => {
  const { member, service, db } = await start(t);
  const { device } = await member('Ada');
  for (const endpoint of ['https://127.0.0.1/', 'http://localhost:3001/api/health', 'https://192.168.1.1/', 'https://fcm.googleapis.com.example.com/x']) {
    const { subscription } = createReceiver();
    const { status, body } = await device.send('PUT', '/push/device', { subscription: { ...subscription, endpoint }, timers: true, recipes: true });
    assert.equal(status, 400);
    assert.match(body.error, /Browser/);
  }
  const { subscription } = createReceiver();
  for (const keys of [{}, { ...subscription.keys, auth: 'kurz' }, { ...subscription.keys, p256dh: randomBytes(65).toString('base64url') }]) {
    assert.equal((await device.send('PUT', '/push/device', { subscription: { ...subscription, keys }, timers: true, recipes: true })).status, 400);
  }
  assert.equal(db.prepare('SELECT count(*) FROM push_devices').pluck().get(), 0);
  // Even if one got into the database on another way.
  const sender = new PushSender({ db, origin: ORIGIN, post: service.post });
  const receiver = { endpoint: 'https://10.0.0.1/', ...subscription.keys };
  assert.equal(await sender.send(receiver, { title: '', body: '', path: '/', tag: '' }, { ttl: 1, isUrgent: false }), 'gone');
  assert.equal(service.requests.length, 0);
});

test('a redirect is not followed', async (t) => {
  // Real requests, but only between two servers in this process.
  const hits: string[] = [];
  const secret = http.createServer((_req, res) => (hits.push('inside'), res.end('secret')));
  const service = http.createServer((_req, res) => (hits.push('service'), res.writeHead(307, { Location: `http://127.0.0.1:${(secret.address() as AddressInfo).port}/` }).end()));
  for (const server of [secret, service]) {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    t.after(() => (server.closeAllConnections(), server.close()));
  }
  const { db } = openDatabase(tempDir(t), config.migrationsDir);
  t.after(() => db.close());
  t.mock.method(console, 'error', () => {});
  const sender = new PushSender({ db, origin: ORIGIN, gateway: `http://127.0.0.1:${(service.address() as AddressInfo).port}/` });
  const { endpoint, subscription } = createReceiver();
  assert.equal(await sender.send({ endpoint, ...subscription.keys }, { title: '', body: '', path: '/', tag: '' }, { ttl: 60, isUrgent: false }), 'failed');
  assert.deepEqual(hits, ['service']);
});

test('the key is made once, stays after a restart and never leaves the server', async (t) => {
  const { db, dataDir, member, phone, service } = await start(t);
  const { device } = await member('Ada', { isAdmin: true });
  const { publicKey, privateKey } = db.prepare('SELECT public_key AS publicKey, private_key AS privateKey FROM push_keys').get() as Record<string, string>;
  const { body } = await device.send('GET', '/push');
  assert.deepEqual(body, { publicKey, device: null });
  const again = testServices({ db, dataDir, push: { origin: ORIGIN, post: service.post } });
  assert.equal(again.push.state('').publicKey, publicKey);
  assert.equal(db.prepare('SELECT count(*) FROM push_keys').pluck().get(), 1);
  assert.equal(JSON.stringify(body).includes(privateKey!), false);
  assert.equal((await phone().send('GET', '/push')).status, 401);
});

test('what goes out is what the services ask for, and only the phone can read it', async (t) => {
  const { subscriber, service, db } = await start(t);
  const { device, received, receiver } = await subscriber('Ada');
  assert.equal((await device.send('POST', '/push/test')).status, 204);
  assert.deepEqual(received().map(({ title }) => title), ['Mundwerk']);
  const [{ headers, body, redirect }] = service.requests as [Request];
  assert.equal(redirect, 'manual');
  assert.equal(Buffer.from(body).includes('Probe'), false);
  assert.throws(() => createReceiver().read(body));
  assert.deepEqual([headers['Content-Encoding'], headers.Urgency, headers.TTL], ['aes128gcm', 'high', '60']);
  const [, token, key] = /^vapid t=([\w.-]+), k=([\w-]+)$/.exec(headers.Authorization!)!;
  assert.equal(key, db.prepare('SELECT public_key FROM push_keys').pluck().get());
  const [head, claims, signature] = token!.split('.') as [string, string, string];
  const point = Buffer.from(key!, 'base64url');
  const jwk = { kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') };
  const publicKey = createPublicKey({ key: jwk, format: 'jwk' });
  assert.ok(verify('sha256', Buffer.from(`${head}.${claims}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url')));
  const { aud, sub, exp } = JSON.parse(Buffer.from(claims, 'base64url').toString());
  assert.deepEqual([aud, sub], [new URL(receiver.endpoint).origin, ORIGIN]);
  // Apple refuses more than a day.
  assert.ok(exp * 1000 > Date.now() && exp * 1000 < Date.now() + 24 * HOUR);
  // And does not want a new one every time.
  await device.send('POST', '/push/test');
  assert.equal(service.requests[1]!.headers.Authorization, headers.Authorization);
});

test('nobody reaches the phone of someone else', async (t) => {
  const { subscriber, member, phone, addUser, login, pass, db } = await start(t);
  const ada = await subscriber('Ada');
  await report(ada.device, timer());
  const before = () => ({
    devices: db.prepare('SELECT * FROM push_devices WHERE user_id = ?').all(ada.id),
    timers: db.prepare('SELECT * FROM push_timers').all(),
  });
  const untouched = before();
  const { device: stranger } = await member('Berta');
  addUser('Cleo', { waiting: true });
  const newcomer = phone();
  await login(newcomer, 'Cleo');
  const { endpoint } = ada.receiver;
  const attempts = [
    ['PUT', '/push/device', { subscription: { ...createReceiver().subscription, endpoint }, timers: true, recipes: true }, 403],
    ['PUT', '/push/timers', { order: 9e12, timers: [] }, 204],
    ['DELETE', '/push/device', undefined, 200],
    ['POST', '/push/test', undefined, 409],
  ] as const;
  for (const [method, path, body, expected] of attempts) {
    assert.equal((await stranger.send(method, path, body)).status, expected, `${method} ${path}`);
    assert.equal((await phone().send(method, path, body)).status, 401);
    assert.equal((await newcomer.send(method, path, body)).status, 403);
    assert.equal((await ada.device.send(method, path, body, { Origin: 'https://example.com' })).status, 403);
    assert.deepEqual(before(), untouched, `${method} ${path}`);
  }
  await pass(10 * MINUTE);
  assert.equal(ada.received().length, 1);
});

test('the same phone with another account belongs to that one', async (t) => {
  const { subscriber, member, write, pass } = await start(t);
  const ada = await subscriber('Ada');
  const berta = await member('Berta');
  // Same address and same keys, so it is the same phone. Its cookie got lost.
  await berta.device.send('PUT', '/push/device', { subscription: ada.receiver.subscription, timers: true, recipes: true });
  assert.equal((await ada.device.send('GET', '/push')).body.device, null);
  await write(berta.device, 'Mondsuppe');
  await pass(10 * MINUTE);
  assert.equal(ada.received().length, 0);
});

test('a timer reports with recipe, step and duration, once', async (t) => {
  const { subscriber, pass, service } = await start(t);
  const { device, received } = await subscriber('Ada', { timers: true, recipes: false });
  const soup = timer();
  assert.equal((await report(device, soup)).status, 204);
  await pass(10 * MINUTE - 1000);
  assert.equal(received().length, 0);
  await pass(1000);
  assert.deepEqual(received(), [
    { title: 'Mondsuppe', body: 'Schritt 3: Die Zeit ist um (10 Minuten).', path: `/rezepte/${soup.recipeId}/kochen?schritt=3`, tag: `timer-${soup.id}` },
  ]);
  assert.deepEqual([service.requests[0]!.headers.Urgency, service.requests[0]!.headers.TTL], ['high', '600']);
  await pass(5000);
  // The network of the phone is slow, when it asked the timer was still running.
  await report(device, { ...soup, left: 2000 });
  await pass(5 * MINUTE);
  assert.equal(received().length, 1);
  // One minute more makes it a new end.
  await report(device, { ...soup, left: MINUTE });
  await pass(MINUTE);
  assert.equal(received().length, 2);
});

test('a paused, extended or ended timer', async (t) => {
  const { subscriber, pass } = await start(t);
  const { device, received } = await subscriber('Ada');
  const [paused, extended, ended] = [timer({ title: 'Pause' }), timer({ title: 'Länger' }), timer({ title: 'Ende' })];
  await report(device, paused, extended, ended);
  await pass(5 * MINUTE);
  await report(device, { ...extended, left: 6 * MINUTE });
  await pass(5 * MINUTE);
  assert.deepEqual(received(), []);
  await pass(MINUTE);
  assert.deepEqual(received().map(({ title }) => title), ['Länger']);
  await report(device, { ...paused, left: 5 * MINUTE });
  await pass(5 * MINUTE);
  assert.deepEqual(received().map(({ title }) => title), ['Länger', 'Pause']);
  await pass(HOUR);
  assert.equal(received().length, 2);
});

test('while the cooking mode is visible the phone takes the message back, and an older request does not bring it back', async (t) => {
  const { subscriber, pass } = await start(t);
  const { device, received } = await subscriber('Ada');
  const soup = timer();
  await device.send('PUT', '/push/timers', { order: 1_000_000, timers: [soup] });
  await pass(10 * MINUTE - 10_000);
  await device.send('PUT', '/push/timers', { order: 1_590_000, timers: [] });
  await device.send('PUT', '/push/timers', { order: 1_589_000, timers: [{ ...soup, left: 11_000 }] });
  await pass(MINUTE);
  assert.equal(received().length, 0);
  // Covered before the end: it is there again.
  await device.send('PUT', '/push/timers', { order: 1_700_000, timers: [{ ...soup, left: 4000 }] });
  await pass(4000);
  assert.equal(received().length, 1);
  // A clock that was put back by more than a moment must not silence the phone.
  await device.send('PUT', '/push/timers', { order: 5, timers: [timer({ left: 1000 })] });
  await pass(1000);
  assert.equal(received().length, 2);
});

test('nonsense about timers is refused, and without the wish nothing is kept', async (t) => {
  const { subscriber, db } = await start(t);
  const { device } = await subscriber('Ada');
  for (const changes of [{ id: 'x' }, { recipeId: '../konto' }, { title: '' }, { title: 'x'.repeat(121) }, { step: -1 }, { step: 1.5 }, { text: 5 }, { text: 'x'.repeat(101) }, { left: -1 }, { left: 1e12 }, { left: '5' }]) {
    assert.equal((await report(device, timer(changes))).status, 400, JSON.stringify(changes));
  }
  assert.equal((await report(device, ...Array.from({ length: 21 }, () => timer()))).status, 400);
  assert.equal((await device.send('PUT', '/push/timers', { timers: [] })).status, 400);
  assert.equal((await report(device, ...Array.from({ length: 20 }, () => timer()))).status, 204);
  const other = await subscriber('Berta', { timers: false, recipes: true });
  await report(other.device, timer());
  assert.equal(db.prepare('SELECT count(*) FROM push_timers').pluck().get(), 20);
  assert.equal((await device.send('PUT', '/push/device', { subscription: createReceiver().subscription, timers: false, recipes: false })).status, 400);
});

test('after a restart what is due still goes out, a timer up to ten minutes late, and nothing twice', async (t) => {
  const { subscriber, services, clock, db, dataDir, service, write, member } = await start(t);
  const { device, received } = await subscriber('Ada');
  const { device: author } = await member('Berta');
  await report(device, timer({ title: 'Knapp', left: 5 * MINUTE }), timer({ title: 'Zu spät', left: 4 * MINUTE }));
  await write(author, 'Mondsuppe');
  await services.push.stop();
  clock.time += 15 * MINUTE;
  for (let restart = 0; restart < 2; restart += 1) {
    const next = testServices({ db, dataDir, now: () => clock.time, push: { origin: ORIGIN, post: service.post } });
    next.push.start();
    await next.push.stop();
  }
  assert.deepEqual(received().map(({ title }) => title), ['Knapp', 'Neues Rezept']);
});

test('if the server dies while sending, nothing comes twice', async (t) => {
  const { subscriber, pass, db, dataDir, clock, service } = await start(t);
  const { device, received } = await subscriber('Ada');
  let answer = (_: Response) => {};
  service.answer = () => new Promise((resolve) => (answer = resolve));
  await report(device, timer({ left: 0 }));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(received().length, 1);
  const next = testServices({ db, dataDir, now: () => clock.time, push: { origin: ORIGIN, post: service.post } });
  next.push.start();
  await next.push.stop();
  answer(new Response(null, { status: 201 }));
  service.answer = () => new Response(null, { status: 201 });
  await pass(MINUTE);
  assert.equal(received().length, 1);
});

test('a new recipe reaches everybody else ten minutes later', async (t) => {
  const { subscriber, write, pass, service } = await start(t);
  const [ada, berta] = [await subscriber('Ada'), await subscriber('Berta')];
  const cleo = await subscriber('Cleo', { timers: true, recipes: false });
  const { id } = await write(ada.device, 'Mondsuppe');
  await pass(10 * MINUTE - 1000);
  assert.equal(service.requests.length, 0);
  await pass(1000);
  assert.deepEqual(berta.received(), [{ title: 'Neues Rezept', body: 'Mondsuppe von Ada', path: `/rezepte/${id}`, tag: `rezept-${id}` }]);
  assert.equal(service.requests[0]!.headers.Urgency, 'normal');
  assert.deepEqual([...ada.received(), ...cleo.received()], []);
  await pass(24 * HOUR);
  assert.equal(service.requests.length, 1);
});

test('several recipes come in one message, without the own ones', async (t) => {
  const { subscriber, write, pass } = await start(t);
  const [ada, berta] = [await subscriber('Ada'), await subscriber('Berta')];
  await write(ada.device, 'Mondsuppe');
  await pass(5 * MINUTE);
  await write(berta.device, 'Sternsuppe');
  await write(ada.device, 'Sonnensuppe');
  await pass(5 * MINUTE);
  assert.deepEqual(berta.received().map(({ title, body, path }) => [title, body, path]), [['2 neue Rezepte', 'Mondsuppe von Ada, Sonnensuppe von Ada', '/']]);
  assert.deepEqual(ada.received().map(({ body }) => body), ['Sternsuppe von Berta']);
  await pass(HOUR);
  assert.equal(berta.received().length, 1);
  const news = (count: number) => newsMessage(Array.from({ length: count }, (_, index) => ({ id: 'x', title: `R${index + 1}`, author_id: 'a', author: 'Ada' }))).body;
  assert.equal(news(4), 'R1 von Ada, R2 von Ada, R3 von Ada und noch eins');
  assert.equal(news(9), 'R1 von Ada, R2 von Ada, R3 von Ada und 6 weitere');
  // The services take 4 KB, also with the longest names.
  const longest = newsMessage(Array.from({ length: 50 }, () => ({ id: randomUUID(), title: 'ß'.repeat(120), author_id: 'a', author: 'ß'.repeat(40) })));
  assert.ok(Buffer.byteLength(JSON.stringify(longest)) < 3000);
});

test('changes, deleted and restored recipes are no news', async (t) => {
  const { subscriber, member, write, pass } = await start(t);
  const { received } = await subscriber('Ada');
  const { device: author } = await member('Berta', { isAdmin: true });
  const changed = await write(author, 'Mondsuppe');
  await pass(10 * MINUTE);
  assert.equal(received().length, 1);
  await author.send('PUT', `/recipes/${changed.id}`, { baseVersion: changed.updatedAt, recipe: { ...changed.recipe, title: 'Neue Mondsuppe' } });
  await author.send('DELETE', `/recipes/${changed.id}`);
  await author.send('POST', `/admin/trash/${changed.id}/restore`);
  await pass(HOUR);
  const mistake = await write(author, 'Versehen');
  await author.send('DELETE', `/recipes/${mistake.id}`);
  await pass(HOUR);
  await author.send('POST', `/admin/trash/${mistake.id}/restore`);
  await pass(HOUR);
  assert.equal(received().length, 1);
});

test('the night ends at eight in Germany, in winter, in summer and when the clocks change', () => {
  const at = (text: string) => Date.parse(text);
  for (const [time, morning] of [
    ['2026-01-05T19:59:59Z', undefined],
    ['2026-01-05T20:00:00Z', '2026-01-06T07:00:00Z'],
    ['2026-01-06T06:59:59.999Z', '2026-01-06T07:00:00Z'],
    ['2026-01-06T07:00:00Z', undefined],
    ['2026-07-05T18:59:00Z', undefined],
    ['2026-07-05T19:00:00Z', '2026-07-06T06:00:00Z'],
    ['2026-07-06T06:00:00Z', undefined],
    // Forward in the night to March 29th, back in the night to October 25th.
    ['2026-03-28T20:30:00Z', '2026-03-29T06:00:00Z'],
    ['2026-03-29T00:59:00Z', '2026-03-29T06:00:00Z'],
    ['2026-03-29T01:00:00Z', '2026-03-29T06:00:00Z'],
    ['2026-03-29T06:00:00Z', undefined],
    ['2026-10-24T19:30:00Z', '2026-10-25T07:00:00Z'],
    ['2026-10-25T00:30:00Z', '2026-10-25T07:00:00Z'],
    ['2026-10-25T06:30:00Z', '2026-10-25T07:00:00Z'],
    ['2026-10-25T07:00:00Z', undefined],
    ['2026-12-31T22:00:00Z', '2027-01-01T07:00:00Z'],
  ] as const) {
    assert.equal(endOfNight(at(time)), morning && at(morning), time);
  }
});

test('at night only timers report, recipes wait until eight', async (t) => {
  const { subscriber, member, write, pass, clock, service } = await start(t);
  const { device, received } = await subscriber('Ada');
  const { device: author } = await member('Berta');
  // Five to nine in the evening: ten minutes later it is night.
  clock.time = Date.UTC(2026, 0, 5, 19, 55);
  await write(author, 'Abendsuppe');
  await pass(10 * MINUTE);
  await pass(5 * HOUR);
  await write(author, 'Nachtsuppe');
  await report(device, timer({ title: 'Brot', left: MINUTE }));
  await pass(MINUTE);
  assert.deepEqual(received().map(({ title }) => title), ['Brot']);
  clock.time = Date.UTC(2026, 0, 6, 6, 59, 59);
  await pass(0);
  assert.equal(service.requests.length, 1);
  await pass(1000);
  assert.deepEqual(received().map(({ title }) => title), ['Brot', '2 neue Rezepte']);
});

test('a service that is busy is asked again, but not at night and not for ever', async (t) => {
  const { subscriber, member, write, pass, clock, service } = await start(t);
  t.mock.method(console, 'error', () => {});
  const { device, received } = await subscriber('Ada');
  const { device: author } = await member('Berta');
  service.answer = () => new Response(null, { status: 503, headers: { 'Retry-After': '120' } });
  await report(device, timer({ left: 0 }));
  await pass(0);
  await pass(119_000);
  assert.equal(received().length, 1);
  await pass(1000);
  assert.equal(received().length, 2);
  await pass(HOUR);
  assert.equal(received().length, 2);
  // Shortly before nine: the message fails, the next try would be at night.
  clock.time = Date.UTC(2026, 0, 5, 19, 49, 30);
  await write(author, 'Mondsuppe');
  service.answer = () => new Response(null, { status: 429, headers: { 'Retry-After': '60' } });
  await pass(10 * MINUTE);
  assert.equal(received().length, 3);
  service.answer = () => new Response(null, { status: 201 });
  await pass(2 * MINUTE);
  assert.equal(received().length, 3);
  clock.time = Date.UTC(2026, 0, 6, 7);
  await pass(0);
  assert.equal(received().length, 4);
  await pass(HOUR);
  assert.equal(received().length, 4);
});

test('an address that is no longer good is deleted, others stay', async (t) => {
  const { subscriber, pass, service, db } = await start(t);
  const [ada, berta] = [await subscriber('Ada'), await subscriber('Berta')];
  for (const status of [404, 410]) {
    service.answer = (endpoint) => new Response(null, { status: endpoint === ada.receiver.endpoint ? status : 201 });
    await ada.device.send('PUT', '/push/device', { subscription: ada.receiver.subscription, timers: true, recipes: true });
    await report(ada.device, timer({ left: 0 }));
    await report(berta.device, timer({ left: 0 }));
    await pass(MINUTE);
    assert.equal((await ada.device.send('GET', '/push')).body.device, null);
  }
  assert.deepEqual(db.prepare('SELECT user_id FROM push_devices').pluck().all(), [berta.id]);
  // The trial says so, and what to do.
  service.answer = () => new Response(null, { status: 410 });
  const { status, body } = await berta.device.send('POST', '/push/test');
  assert.deepEqual([status, body.code], [409, 'no_device']);
});

test('logging out, locking and a new start password end the notifications, an own new password only on other phones', async (t) => {
  const { subscriber, member, login, phone, pass, service } = await start(t);
  const { device: chief } = await member('Chefin', { isAdmin: true });
  const out = await subscriber('Ada');
  await report(out.device, timer());
  await out.device.send('POST', '/logout');
  const locked = await subscriber('Berta');
  await report(locked.device, timer());
  await chief.send('PATCH', `/admin/users/${locked.id}`, { active: false });
  const reset = await subscriber('Cleo');
  await report(reset.device, timer());
  await chief.send('POST', `/admin/users/${reset.id}/start-password`);
  await pass(10 * MINUTE);
  assert.equal(service.requests.length, 0);

  const own = await subscriber('Dora');
  const second = phone();
  await login(second, 'Dora');
  const { subscription } = createReceiver();
  await second.send('PUT', '/push/device', { subscription, timers: true, recipes: true });
  await report(own.device, timer());
  assert.equal((await own.device.send('POST', '/password', { currentPassword: 'suppe-im-topf', password: 'ein-neues-wort' })).status, 200);
  assert.deepEqual((await own.device.send('GET', '/push')).body.device, { timers: true, recipes: true });
  assert.equal((await second.send('GET', '/session')).status, 401);
  await pass(10 * MINUTE);
  assert.equal(own.received().length, 1);
  assert.equal(service.requests.length, 1);
});

test('whoever has not opened the app for as long as a session lasts gets nothing', async (t) => {
  const { subscriber, member, write, pass, clock, service } = await start(t);
  await subscriber('Ada');
  const later = await member('Berta');
  clock.time += 91 * 24 * HOUR;
  await later.device.send('POST', '/login', { name: 'Berta', password: 'suppe-im-topf' });
  await write(later.device, 'Mondsuppe');
  await pass(10 * MINUTE);
  assert.equal(service.requests.length, 0);
});

test('nothing secret gets into the log', async (t) => {
  const log = t.mock.method(console, 'error', () => {});
  const { subscriber, service, db } = await start(t);
  const { device, receiver } = await subscriber('Ada');
  for (const answer of [() => new Response(null, { status: 400 }), () => Promise.reject(new TypeError('failed', { cause: { code: 'ECONNRESET' } }))]) {
    service.answer = answer;
    assert.equal((await device.send('POST', '/push/test')).status, 502);
  }
  const text = JSON.stringify(log.mock.calls.map((call) => call.arguments));
  assert.equal(log.mock.callCount(), 2);
  for (const secret of [new URL(receiver.endpoint).pathname, receiver.subscription.keys.auth, db.prepare('SELECT private_key FROM push_keys').pluck().get() as string]) assert.equal(text.includes(secret), false);
});
