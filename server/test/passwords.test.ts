import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStartPassword, hashPassword, verifyPassword } from '../src/passwords.ts';

test('hash has its own salt and carries the OWASP parameters', async () => {
  const [first, second] = await Promise.all([hashPassword('gleiches-passwort'), hashPassword('gleiches-passwort')]);
  assert.match(first, /^\$scrypt\$ln=17,r=8,p=1\$/);
  assert.notEqual(first, second);
  assert.equal(await verifyPassword('gleiches-passwort', first), true);
  assert.equal(await verifyPassword('anderes-passwort', first), false);
});

test('stored parameters are used, so they can be raised later', async () => {
  // "scrypt" test vector from RFC 7914, section 12.
  const key = Buffer.from('fdbabe1c9d3472007856e7190d01e9fe7c6ad7cbc8237830e77376634b373162', 'hex');
  const hash = `$scrypt$ln=10,r=8,p=16$${Buffer.from('NaCl').toString('base64url')}$${key.toString('base64url')}`;
  assert.equal(await verifyPassword('password', hash), true);
});

test('an umlaut typed as two characters is the same password', async () => {
  assert.equal(await verifyPassword('gemu\u0308sesuppe', await hashPassword('gem\u00fcsesuppe')), true);
});

test('only a few calculations may wait', async () => {
  const results = await Promise.allSettled(Array.from({ length: 11 }, () => hashPassword('viele-auf-einmal')));
  assert.equal(results.filter((result) => result.status === 'rejected').length, 1);
});

test('start passwords differ', () => {
  assert.equal(new Set(Array.from({ length: 100 }, createStartPassword)).size, 100);
});
