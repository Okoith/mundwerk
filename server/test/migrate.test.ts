import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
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

test('a database from 2.1.1 keeps every recipe, draft, recording and cost', (t) => {
  const data = tempDir(t);
  const old = tempDir(t);
  for (const name of fs.readdirSync(config.migrationsDir)) if (name < '013') fs.copyFileSync(path.join(config.migrationsDir, name), path.join(old, name));
  const before = open(t, data, old).db;
  assert.equal(before.prepare('SELECT count(*) FROM schema_migrations').pluck().get(), 12);
  const time = '2026-12-31T10:00:00.000Z';
  before.exec(`
    INSERT INTO users (id, name, name_key, password_hash, is_admin, must_change_password, active, created_at) VALUES ('u1', 'Topflappen', 'topflappen', 'x', 1, 0, 1, '${time}');
    INSERT INTO recipes (id, title, minutes, base_portions, author_id, created_at, updated_at) VALUES ('r1', 'Mondfladen', 30, 4, 'u1', '${time}', '${time}');
    INSERT INTO recipes (id, title, base_portions, author_id, created_at, updated_at, deleted_at) VALUES ('r2', 'Sternsuppe', 2, 'u1', '${time}', '${time}', '${time}');
    INSERT INTO ingredients (id, recipe_id, position, amount, unit, entered_unit, name) VALUES ('i1', 'r1', 0, 250, 'g', 'g', 'Mondmehl');
    INSERT INTO steps (id, recipe_id, position, text) VALUES ('s1', 'r1', 0, 'Kneten.');
    INSERT INTO step_ingredients (step_id, ingredient_id, position, share) VALUES ('s1', 'i1', 0, 0.5);
    INSERT INTO favorites (user_id, recipe_id, created_at) VALUES ('u1', 'r1', '${time}');
    INSERT INTO drafts (id, user_id, status, service, audio_file, audio_seconds, transcript, payload, error, attempts, created_at, updated_at) VALUES
      ('d1', 'u1', 'ready', 'whisper', 'd1.webm', 12.5, 'Man nehme', '{"recipe":{}}', NULL, 1, '${time}', '${time}'),
      ('d2', 'u1', 'uploaded', 'elevenlabs', 'd2.mp4', NULL, NULL, NULL, NULL, 0, '${time}', '${time}'),
      ('d3', 'u1', 'failed', 'whisper', 'd3.webm', 3, 'Hallo', NULL, 'tidy_no_recipe', 2, '${time}', '${time}');
    INSERT INTO ai_usage (id, user_id, purpose, model, status, cost, is_estimate, day, created_at) VALUES
      ('z', 'u1', 'recording', 'm', 'ok', 5, 0, '2026-12-31', '${time}'), ('a', NULL, 'trial', 'm', 'failed', 7, 1, '2026-12-31', '${time}');
  `);
  const tables = before.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT IN ('schema_migrations', 'drafts')").pluck().all() as string[];
  const readAll = (db: typeof before) => Object.fromEntries(tables.map((table) => [table, db.prepare(`SELECT * FROM "${table}"`).all()]));
  const everything = readAll(before);
  const drafts = before.prepare('SELECT * FROM drafts ORDER BY id').all() as object[];
  before.close();

  const { db, applied } = open(t, data, config.migrationsDir);
  assert.deepEqual(applied, ['013-recipe-photos.sql', '014-push.sql', '015-shared-shopping.sql', '016-shopping-news.sql']);
  assert.deepEqual(readAll(db), everything);
  assert.deepEqual(
    db.prepare('SELECT * FROM drafts ORDER BY id').all(),
    drafts.map((draft) => ({ ...draft, kind: 'recording', choices: null, wanted: null })),
  );
  // Still tied to the account.
  db.exec("DELETE FROM recipes; DELETE FROM users WHERE id = 'u1'");
  assert.equal(db.prepare('SELECT count(*) FROM drafts').pluck().get(), 0);
});
