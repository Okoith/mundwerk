import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PASSWORD, startApi } from './api-helpers.ts';

test('every admin route fails without login, for members and with a start password', async (t) => {
  const { users, phone, addUser, member } = await startApi(t);
  const target = addUser('Ziel');
  const strangers = {
    nobody: { device: phone(), status: 401 },
    member: { device: (await member('Testkoch')).device, status: 403 },
    'admin with start password': {
      device: (await member('Neuling', { isAdmin: true, waiting: true })).device,
      status: 403,
    },
  };
  const routes = [
    ['GET', '/admin/users'],
    ['POST', '/admin/users', { name: 'Eindringling' }],
    ['PATCH', `/admin/users/${target.id}`, { name: 'Umbenannt' }],
    ['PATCH', `/admin/users/${target.id}`, { isAdmin: true }],
    ['PATCH', `/admin/users/${target.id}`, { active: false }],
    ['POST', `/admin/users/${target.id}/start-password`, {}],
    ['GET', '/admin/missing'],
  ] as const;
  const before = users.list();
  for (const [who, { device, status }] of Object.entries(strangers)) {
    for (const [method, path, body] of routes) {
      const reply = await device.send(method, path, body);
      assert.equal(reply.status, status, `${who}: ${method} ${path}`);
    }
  }
  assert.deepEqual(users.list(), before);
});

test('an admin creates an account that starts with the shown password', async (t) => {
  const { phone, login, member } = await startApi(t);
  const admin = await member('Chefin', { isAdmin: true });
  const created = await admin.send('POST', '/admin/users', { name: '  Änne   Löffel ' });
  assert.equal(created.status, 201);
  const { user, startPassword } = created.body;
  assert.deepEqual({ ...user, id: '' }, { id: '', name: 'Änne Löffel', isAdmin: false, status: 'waiting' });
  assert.match(startPassword, /^[bcdfghjkmnpqrstvwxz]{4}(-[bcdfghjkmnpqrstvwxz]{4}){2}$/);

  const list = await admin.send('GET', '/admin/users');
  assert.deepEqual(list.body.map((entry: { name: string }) => entry.name), ['Änne Löffel', 'Chefin']);
  assert.doesNotMatch(JSON.stringify(list.body), /scrypt|password/i);

  const reply = await login(phone(), 'änne löffel', startPassword);
  assert.equal(reply.body.mustChangePassword, true);
});

test('names are unique regardless of case, and must make sense', async (t) => {
  const { addUser, member } = await startApi(t);
  const admin = await member('Chefin', { isAdmin: true });
  const other = addUser('Änne');
  assert.equal((await admin.send('POST', '/admin/users', { name: 'äNNE' })).status, 409);
  assert.equal((await admin.send('PATCH', `/admin/users/${admin.id}`, { name: 'änne' })).status, 409);
  for (const name of ['', '   ', 'x'.repeat(41), 'a\u0007b', 5, null]) {
    assert.equal((await admin.send('POST', '/admin/users', { name })).status, 400, String(name));
  }
  const renamed = await admin.send('PATCH', `/admin/users/${other.id}`, { name: 'ÄNNE' });
  assert.equal(renamed.body.name, 'ÄNNE');
});

test('locking ends all sessions at once, unlocking allows a new login', async (t) => {
  const { phone, login, member } = await startApi(t);
  const admin = await member('Chefin', { isAdmin: true });
  const cook = await member('Testkoch');
  const locked = await admin.send('PATCH', `/admin/users/${cook.id}`, { active: false });
  assert.equal(locked.body.status, 'locked');
  assert.equal((await cook.device.send('GET', '/session')).status, 401);
  assert.equal((await login(phone(), 'Testkoch')).status, 403);

  await admin.send('PATCH', `/admin/users/${cook.id}`, { active: true });
  assert.equal((await cook.device.send('GET', '/session')).status, 401);
  assert.equal((await login(phone(), 'Testkoch')).status, 200);
});

test('a new start password ends all sessions and replaces the old password', async (t) => {
  const { phone, login, member } = await startApi(t);
  const admin = await member('Chefin', { isAdmin: true });
  const cook = await member('Testkoch');
  const reply = await admin.send('POST', `/admin/users/${cook.id}/start-password`);
  assert.equal(reply.status, 200);
  assert.equal(reply.body.user.status, 'waiting');
  assert.equal((await cook.device.send('GET', '/session')).status, 401);
  assert.equal((await login(phone(), 'Testkoch', PASSWORD)).status, 401);
  assert.equal((await login(phone(), 'Testkoch', reply.body.startPassword)).body.mustChangePassword, true);
});

test('admin rights can be given and taken, but nobody can shut themselves out', async (t) => {
  const { users, member } = await startApi(t);
  const admin = await member('Chefin', { isAdmin: true });
  const cook = await member('Testkoch');
  for (const change of [{ active: false }, { isAdmin: false }, { name: 'Neu', isAdmin: false }]) {
    assert.equal((await admin.send('PATCH', `/admin/users/${admin.id}`, change)).status, 400);
  }
  assert.equal((await admin.send('POST', `/admin/users/${admin.id}/start-password`)).status, 400);
  assert.equal(users.byId(admin.id)!.name, 'Chefin');

  await admin.send('PATCH', `/admin/users/${cook.id}`, { isAdmin: true });
  assert.equal((await cook.send('GET', '/admin/users')).status, 200);
  await admin.send('PATCH', `/admin/users/${cook.id}`, { isAdmin: false });
  assert.equal((await cook.send('GET', '/admin/users')).status, 403);
});

test('two admins cannot remove each other at the same moment', async (t) => {
  const { users, member } = await startApi(t);
  const first = await member('Chefin', { isAdmin: true });
  const second = await member('Chef', { isAdmin: true });
  await Promise.all([
    first.send('PATCH', `/admin/users/${second.id}`, { isAdmin: false }),
    second.send('PATCH', `/admin/users/${first.id}`, { active: false }),
  ]);
  assert.ok(users.list().some((user) => user.is_admin === 1 && user.active === 1));
});

test('wrong input and unknown accounts are refused', async (t) => {
  const { member } = await startApi(t);
  const admin = await member('Chefin', { isAdmin: true });
  assert.equal((await admin.send('PATCH', '/admin/users/unbekannt', { active: false })).status, 404);
  assert.equal((await admin.send('POST', '/admin/users/unbekannt/start-password')).status, 404);
  assert.equal((await admin.send('PATCH', `/admin/users/${admin.id}`, { isAdmin: 'nein' })).status, 400);
});
