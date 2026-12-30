import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DAY, ORIGIN, PASSWORD, startApi } from './api-helpers.ts';

test('login sets a safe cookie, and only the hash of the token is stored', async (t) => {
  const { db, phone, addUser, login } = await startApi(t);
  addUser('Testkoch');
  const device = phone();
  const reply = await login(device, '  testKOCH ');
  assert.equal(reply.status, 200);
  assert.equal(reply.body.name, 'Testkoch');

  const cookies = reply.headers.getSetCookie();
  assert.equal(cookies.length, 1);
  for (const part of [/HttpOnly/, /Secure/, /SameSite=Lax/, /Path=\//, /Max-Age=7776000/]) {
    assert.match(cookies[0]!, part);
  }
  const token = device.cookie.split('=')[1]!;
  const stored = db.prepare<[], { token_hash: string }>('SELECT token_hash FROM sessions').all();
  assert.equal(stored.length, 1);
  assert.notEqual(stored[0]!.token_hash, token);
  assert.equal((await device.send('GET', '/session')).status, 200);
});

test('without a session everything but health, login and logout is closed', async (t) => {
  const { phone } = await startApi(t);
  const device = phone();
  assert.equal((await device.send('GET', '/health')).status, 200);
  for (const [method, path] of [
    ['GET', '/session'],
    ['POST', '/password'],
    ['GET', '/missing'],
  ] as const) {
    const reply = await device.send(method, path, method === 'POST' ? {} : undefined);
    assert.equal(reply.status, 401, path);
    assert.equal(reply.body.code, 'unauthenticated');
  }
  const forged = await device.send('GET', '/session', undefined, { Cookie: 'mundwerk_session=erfunden' });
  assert.equal(forged.status, 401);
});

test('no API response may be stored by the browser', async (t) => {
  const { phone, addUser, login } = await startApi(t);
  addUser('Testkoch');
  const device = phone();
  const replies = [
    await device.send('GET', '/session'),
    await login(device, 'Testkoch'),
    await device.send('GET', '/session'),
    await device.send('GET', '/missing'),
    await device.send('POST', '/logout'),
  ];
  for (const reply of replies) assert.equal(reply.headers.get('cache-control'), 'no-store');
});

test('unknown name and wrong password look the same and take the same time', async (t) => {
  const { phone, addUser, login } = await startApi(t);
  addUser('Testkoch');
  const measure = async (name: string) => {
    const start = performance.now();
    const reply = await login(phone(), name, 'falsches-passwort');
    return { reply, time: performance.now() - start };
  };
  await measure('Aufwärmen');
  const known = await measure('Testkoch');
  const unknown = await measure('Niemand');
  assert.equal(known.reply.status, 401);
  assert.deepEqual(known.reply.body, unknown.reply.body);
  // Skipping the calculation would be about a hundred times faster.
  assert.ok(unknown.time > known.time / 3 && known.time > unknown.time / 3, `${known.time} ${unknown.time}`);
});

test('a locked account is only told so with the right password', async (t) => {
  const { users, phone, addUser, login } = await startApi(t);
  users.setActive(addUser('Testkoch').id, false);
  assert.equal((await login(phone(), 'Testkoch', 'falsches-passwort')).status, 401);
  const reply = await login(phone(), 'Testkoch');
  assert.equal(reply.status, 403);
  assert.match(reply.body.error, /gesperrt/);
  assert.equal(reply.headers.getSetCookie().length, 0);
});

test('changing requests need the right origin', async (t) => {
  const { phone, addUser, login, member } = await startApi(t);
  const admin = await member('Chefin', { isAdmin: true });
  addUser('Testkoch');
  for (const Origin of ['https://evil.test', 'null', '', `${ORIGIN}.evil.test`, 'http://mundwerk.test']) {
    const reply = await phone().send('POST', '/login', { name: 'Testkoch', password: PASSWORD }, { Origin });
    assert.equal(reply.status, 403, Origin);
    assert.equal(reply.headers.getSetCookie().length, 0);
    assert.equal((await admin.send('POST', '/logout', {}, { Origin })).status, 403);
    assert.equal((await admin.send('PATCH', `/admin/users/${admin.id}`, { name: 'X' }, { Origin })).status, 403);
  }
  assert.equal((await admin.send('GET', '/session')).body.name, 'Chefin');
  assert.equal((await login(phone(), 'Testkoch')).status, 200);
});

test('a start password only allows to set an own one and to log out', async (t) => {
  const { phone, login, member } = await startApi(t);
  const cook = await member('Testkoch', { waiting: true, isAdmin: true });
  assert.equal((await cook.send('GET', '/session')).body.mustChangePassword, true);
  for (const path of ['/admin/users', '/missing']) {
    const reply = await cook.send('GET', path);
    assert.equal(reply.status, 403, path);
    assert.equal(reply.body.code, 'password_change_required');
  }

  assert.match((await cook.send('POST', '/password', { password: 'zu-kurz-9' })).body.error, /mindestens 10/);
  assert.match((await cook.send('POST', '/password', { password: PASSWORD })).body.error, /Startpasswort/);
  assert.equal((await cook.send('POST', '/password', { password: 'x'.repeat(201) })).status, 400);

  const reply = await cook.send('POST', '/password', { password: 'mein-eigenes-1' });
  assert.equal(reply.status, 200);
  assert.equal(reply.body.mustChangePassword, false);
  assert.equal((await cook.device.send('GET', '/admin/users')).status, 200);
  assert.equal((await login(phone(), 'Testkoch')).status, 401);
  assert.equal((await login(phone(), 'Testkoch', 'mein-eigenes-1')).status, 200);

  const waiting = await member('Anderer', { waiting: true });
  assert.equal((await waiting.send('POST', '/logout')).status, 204);
});

test('changing the password needs the old one and ends the other sessions', async (t) => {
  const { phone, login, member } = await startApi(t);
  const cook = await member('Testkoch');
  const tablet = phone();
  await login(tablet, 'Testkoch');

  const password = 'ein-neues-passwort';
  for (const body of [{ password }, { password, currentPassword: 'falsches-passwort' }]) {
    assert.equal((await cook.device.send('POST', '/password', body)).status, 400);
  }
  assert.equal((await tablet.send('GET', '/session')).status, 200);

  const before = cook.device.cookie;
  const reply = await cook.device.send('POST', '/password', { password, currentPassword: PASSWORD });
  assert.equal(reply.status, 200);
  assert.notEqual(cook.device.cookie, before);
  assert.equal((await cook.device.send('GET', '/session')).status, 200);
  assert.equal((await tablet.send('GET', '/session')).status, 401);
  assert.equal((await cook.device.send('GET', '/session', undefined, { Cookie: before })).status, 401);
});

test('logging out ends this session on the server, and no other', async (t) => {
  const { phone, login, member } = await startApi(t);
  const cook = await member('Testkoch');
  const tablet = phone();
  await login(tablet, 'Testkoch');
  const { cookie } = cook.device;
  assert.equal((await cook.device.send('POST', '/logout')).status, 204);
  assert.equal((await phone().send('GET', '/session', undefined, { Cookie: cookie })).status, 401);
  assert.equal((await tablet.send('GET', '/session')).status, 200);
});

test('a session ends after 90 days without use, and use extends it', async (t) => {
  const { clock, phone, login, member } = await startApi(t);
  const { device } = await member('Testkoch');
  const unused = phone();
  await login(unused, 'Testkoch');

  assert.equal((await device.send('GET', '/session')).headers.getSetCookie().length, 0);
  clock.time += 80 * DAY;
  const extended = await device.send('GET', '/session');
  assert.match(extended.headers.getSetCookie()[0]!, /Max-Age=7776000/);

  clock.time += 11 * DAY;
  assert.equal((await unused.send('GET', '/session')).status, 401);
  assert.equal((await device.send('GET', '/session')).status, 200);
  clock.time += 90 * DAY;
  assert.equal((await device.send('GET', '/session')).status, 401);
});

test('passwords and tokens never reach the log', async (t) => {
  const lines: string[] = [];
  for (const method of ['log', 'info', 'warn', 'error'] as const) {
    t.mock.method(console, method, (...values: unknown[]) => lines.push(values.map(String).join(' ')));
  }
  const { db, phone, addUser, login } = await startApi(t);
  addUser('Testkoch');
  await login(phone(), 'Testkoch', 'falsches-passwort');
  db.exec('DROP TABLE sessions');
  const reply = await login(phone(), 'Testkoch');
  assert.equal(reply.status, 500);
  assert.doesNotMatch(reply.body.error, /sessions/);
  assert.equal(lines.length, 1);
  assert.doesNotMatch(lines.join('\n'), new RegExp(`${PASSWORD}|falsches|scrypt|Testkoch`));
});
