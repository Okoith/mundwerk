import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { config } from '../src/config.ts';
import { openDatabase } from '../src/db.ts';
import { tempDir, writeFiles } from './helpers.ts';

const pots = 'CREATE TABLE pots (id INTEGER PRIMARY KEY, name TEXT NOT NULL);';
const lids = 'CREATE TABLE lids (id INTEGER PRIMARY KEY, pot_id INTEGER NOT NULL REFERENCES pots(id));';

function open(t: TestContext, dataDir: string, migrationsDir: string) {
  const result = openDatabase(dataDir, migrationsDir);
  t.after(() => result.db.close());
  return result;
}

test('opens an empty database with WAL and foreign keys', (t) => {
  const { db } = open(t, tempDir(t), config.migrationsDir);
  assert.equal(db.pragma('journal_mode', { simple: true }), 'wal');
  assert.equal(db.pragma('foreign_keys', { simple: true }), 1);
});

test('runs all migrations on an empty database, and none twice', (t) => {
  const data = tempDir(t);
  const migrations = writeFiles(tempDir(t), { '001-pots.sql': pots, '002-lids.sql': lids });
  assert.deepEqual(open(t, data, migrations).applied, ['001-pots.sql', '002-lids.sql']);
  assert.deepEqual(open(t, data, migrations).applied, []);
});

test('runs only the new migration on an existing database and keeps its data', (t) => {
  const data = tempDir(t);
  const migrations = writeFiles(tempDir(t), { '001-pots.sql': pots });
  open(t, data, migrations).db.exec("INSERT INTO pots (name) VALUES ('Suppentopf')");

  writeFiles(migrations, { '002-lids.sql': lids });
  const { db, applied } = open(t, data, migrations);
  assert.deepEqual(applied, ['002-lids.sql']);
  assert.deepEqual(db.prepare('SELECT name FROM pots').all(), [{ name: 'Suppentopf' }]);
  assert.throws(() => db.exec('INSERT INTO lids (pot_id) VALUES (99)'), /FOREIGN KEY/);
});

test('rolls a failing migration back completely', (t) => {
  const data = tempDir(t);
  const broken = writeFiles(tempDir(t), { '001-pots.sql': `${pots} SELECT * FROM missing;` });
  assert.throws(() => openDatabase(data, broken), /no such table/);

  const fixed = writeFiles(tempDir(t), { '001-pots.sql': pots });
  assert.deepEqual(open(t, data, fixed).applied, ['001-pots.sql']);
});

test('rejects a migration that leaves broken foreign keys', (t) => {
  const migrations = writeFiles(tempDir(t), {
    '001-pots.sql': `${pots} ${lids} INSERT INTO lids (pot_id) VALUES (99);`,
  });
  assert.throws(() => openDatabase(tempDir(t), migrations), /broken foreign keys/);
});

test('refuses changed, unknown and wrongly numbered migrations', (t) => {
  const data = tempDir(t);
  open(t, data, writeFiles(tempDir(t), { '001-pots.sql': pots }));

  const changed = writeFiles(tempDir(t), { '001-pots.sql': `${pots} -- edited` });
  assert.throws(() => openDatabase(data, changed), /was changed/);
  assert.throws(() => openDatabase(data, tempDir(t)), /newer than this app/);

  const gap = writeFiles(tempDir(t), { '001-pots.sql': pots, '003-lids.sql': lids });
  assert.throws(() => openDatabase(tempDir(t), gap), /without gaps/);
  const badName = writeFiles(tempDir(t), { 'pots.sql': pots });
  assert.throws(() => openDatabase(tempDir(t), badName), /not valid/);
});

test('adds the accounts to a database from step 1.1, which had no tables yet', (t) => {
  const data = tempDir(t);
  open(t, data, tempDir(t));
  const { db, applied } = open(t, data, config.migrationsDir);
  assert.equal(applied[0], '001-accounts.sql');
  assert.equal(db.prepare('SELECT count(*) FROM users').pluck().get(), 0);
});
