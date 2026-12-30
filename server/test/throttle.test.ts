import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HttpError } from '../src/errors.ts';
import { LoginThrottle, addressKey } from '../src/throttle.ts';
import { startApi } from './api-helpers.ts';

const MINUTE = 60 * 1000;

function setup() {
  const clock = { time: 1_000_000_000 };
  const throttle = new LoginThrottle(() => clock.time);
  const attempt = async (account: string, ip: string, right = false) => {
    try {
      return await throttle.guard(account, ip, async () => right);
    } catch (error) {
      assert.ok(error instanceof HttpError && error.status === 429);
      return 'throttled';
    }
  };
  return { clock, throttle, attempt };
}

test('five wrong passwords stop an address for this account, for a limited time', async () => {
  const { clock, attempt } = setup();
  for (let i = 0; i < 5; i++) assert.equal(await attempt('koch', '192.0.2.1'), false);
  assert.equal(await attempt('koch', '192.0.2.1', true), 'throttled');
  // Refused attempts must not extend the wait.
  clock.time += 14 * MINUTE;
  assert.equal(await attempt('koch', '192.0.2.1', true), 'throttled');
  clock.time += MINUTE;
  assert.equal(await attempt('koch', '192.0.2.1', true), true);
});

test('an attack on an account never keeps its owner out', async () => {
  const { attempt } = setup();
  for (let i = 0; i < 100; i++) await attempt('koch', `198.51.100.${i}`);
  assert.equal(await attempt('koch', '192.0.2.1'), false);
  assert.equal(await attempt('koch', '192.0.2.1', true), true);
  // Everyone else gets fewer tries while it lasts.
  assert.equal(await attempt('koch', '203.0.113.1'), false);
  assert.equal(await attempt('koch', '203.0.113.1'), false);
  assert.equal(await attempt('koch', '203.0.113.1'), 'throttled');
});

test('an address is stopped across accounts, a login in between does not help', async () => {
  const { attempt } = setup();
  for (let i = 0; i < 20; i++) {
    assert.equal(await attempt(`koch${i}`, '192.0.2.1'), false);
    if (i < 19) assert.equal(await attempt('eigenes', '192.0.2.1', true), true);
  }
  assert.equal(await attempt('eigenes', '192.0.2.1', true), 'throttled');
  assert.equal(await attempt('eigenes', '192.0.2.2', true), true);
});

test('parallel attempts cannot slip through, and a busy server does not count', async () => {
  const { throttle, attempt } = setup();
  for (let i = 0; i < 10; i++) {
    await assert.rejects(throttle.guard('koch', '192.0.2.1', () => Promise.reject(new Error('busy'))), /busy/);
  }
  const results = await Promise.all(Array.from({ length: 8 }, () => attempt('koch', '192.0.2.1')));
  assert.equal(results.filter((result) => result === false).length, 5);
});

test('IPv6 addresses count per network, mapped IPv4 as IPv4', () => {
  assert.equal(addressKey('::ffff:192.0.2.1'), '192.0.2.1');
  assert.equal(addressKey('2001:db8:1:2:aaaa::1'), '2001:db8:1:2');
  assert.equal(addressKey('2001:db8:1:2:bbbb:0:0:2'), '2001:db8:1:2');
  assert.equal(addressKey('2001:db8::1'), '2001:db8:0:0');
  assert.equal(addressKey('::1'), '0:0:0:0');
});

test('the login uses the address nginx reports, not one the caller made up', async (t) => {
  const { phone, addUser, login } = await startApi(t);
  addUser('Testkoch');
  const attacker = phone();
  for (let i = 0; i < 5; i++) {
    const headers = { 'X-Forwarded-For': `203.0.113.${i}, 198.51.100.7` };
    const reply = await attacker.send('POST', '/login', { name: 'Testkoch', password: 'falsches-passwort' }, headers);
    assert.equal(reply.status, 401);
  }
  const blocked = await login(phone('198.51.100.7'), 'Testkoch');
  assert.equal(blocked.status, 429);
  assert.match(blocked.body.error, /Warte 15 Minuten/);
  assert.equal(blocked.headers.get('retry-after'), '900');
  assert.equal((await login(phone('192.0.2.1'), 'Testkoch')).status, 200);
});
