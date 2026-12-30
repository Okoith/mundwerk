import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { config } from '../src/config.ts';
import { openDatabase } from '../src/db.ts';
import { verifyPassword } from '../src/passwords.ts';
import { Users } from '../src/users.ts';
import { tempDir } from './helpers.ts';

function setup(t: TestContext) {
  const dataDir = tempDir(t);
  const { db } = openDatabase(dataDir, config.migrationsDir);
  t.after(() => db.close());
  const run = async (input: string, ...args: string[]) => {
    const script = path.join(import.meta.dirname, '../src/admin-cli.ts');
    const child = spawn(process.execPath, [script, ...args], { env: { ...process.env, DATA_DIR: dataDir } });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.stdin.end(input);
    const code = await new Promise((resolve) => child.once('close', resolve));
    return { code, output, startPassword: /Startpasswort: (\S+)/.exec(output)?.[1] ?? '' };
  };
  return { users: new Users(db), run };
}

test('creates the first admin while the app has the database open', async (t) => {
  const { users, run } = setup(t);
  const { code, startPassword } = await run('Chefin\n');
  assert.equal(code, 0);
  const admin = users.byName('Chefin')!;
  assert.deepEqual([admin.is_admin, admin.active, admin.must_change_password], [1, 1, 1]);
  assert.equal(await verifyPassword(startPassword, admin.password_hash), true);
});

test('gives an existing admin a new start password and unlocks it', async (t) => {
  const { users, run } = setup(t);
  await run('Chefin\n');
  const before = users.byName('Chefin')!;
  users.setActive(before.id, false);
  const { startPassword } = await run('chefin\n');
  const after = users.byName('Chefin')!;
  assert.equal(after.id, before.id);
  assert.equal(after.active, 1);
  assert.equal(await verifyPassword(startPassword, after.password_hash), true);
});

test('does nothing for a typo, an empty name, an argument or an abort', async (t) => {
  const { users, run } = setup(t);
  await run('Chefin\n');
  const before = users.list();
  assert.match((await run('Chefinn\n')).output, /Admin ist schon: Chefin/);
  for (const result of [await run('\n'), await run(''), await run('Chefin\n', 'geheim')]) {
    assert.equal(result.code, 1);
    assert.equal(result.startPassword, '');
  }
  assert.deepEqual(users.list(), before);
});
