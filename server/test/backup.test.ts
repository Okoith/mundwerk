import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import Database from 'better-sqlite3';
import { createBackup, listBackups, restoreBackup } from '../src/backup.ts';
import { openDatabase } from '../src/db.ts';
import { dbPath, imagesPath } from '../src/paths.ts';
import { tempDir, writeFiles } from './helpers.ts';

const day = (number: number) => new Date(Date.UTC(2026, 0, number, 2, 30));

function setup(t: TestContext) {
  const dataDir = tempDir(t);
  const backupDir = tempDir(t);
  const migrations = writeFiles(tempDir(t), { '001-pots.sql': 'CREATE TABLE pots (name TEXT NOT NULL);' });
  const { db } = openDatabase(dataDir, migrations);
  t.after(() => db.close());
  const add = (name: string) => db.prepare('INSERT INTO pots VALUES (?)').run(name);
  const backup = (now: Date) => createBackup({ dataDir, backupDir, keepDays: 14, now });
  return { dataDir, backupDir, db, add, backup };
}

function pots(dir: string): unknown[] {
  const db = new Database(dbPath(dir), { readonly: true });
  try {
    return db.prepare('SELECT name FROM pots ORDER BY rowid').pluck().all();
  } finally {
    db.close();
  }
}

test('backs up a database in use, including what is still in the WAL', async (t) => {
  const { dataDir, backupDir, add, backup } = setup(t);
  add('Suppentopf');
  writeFiles(imagesPath(dataDir), { 'a.webp': 'picture' });
  assert.ok(fs.statSync(`${dbPath(dataDir)}-wal`).size > 0);

  const target = path.join(backupDir, await backup(day(1)));
  assert.deepEqual(pots(target), ['Suppentopf']);
  assert.equal(fs.readFileSync(path.join(imagesPath(target), 'a.webp'), 'utf8'), 'picture');
  assert.deepEqual(fs.readdirSync(target).sort(), ['images', 'mundwerk.db']);
});

test('keeps 14 days, and nothing it did not create is removed', async (t) => {
  const { backupDir, backup } = setup(t);
  writeFiles(backupDir, { 'notiz.txt': 'keep me' });
  for (const number of [1, 2, 16]) await backup(day(number));
  assert.deepEqual(listBackups(backupDir), ['2026-01-02T02-30-00Z', '2026-01-16T02-30-00Z']);
  assert.ok(fs.existsSync(path.join(backupDir, 'notiz.txt')));
});

test('shares unchanged images between backups, also after the old one is gone', async (t) => {
  const { dataDir, backupDir, backup } = setup(t);
  writeFiles(imagesPath(dataDir), { 'a.webp': 'picture' });
  const image = (name: string) => path.join(imagesPath(path.join(backupDir, name)), 'a.webp');
  const first = image(await backup(day(1)));
  const second = image(await backup(day(2)));
  assert.equal(fs.statSync(first).ino, fs.statSync(second).ino);
  await backup(day(16));
  assert.equal(fs.existsSync(first), false);
  assert.equal(fs.readFileSync(second, 'utf8'), 'picture');
});

test('includes images in subfolders, shares and restores them', async (t) => {
  const { dataDir, backupDir, db, backup } = setup(t);
  writeFiles(imagesPath(dataDir), { 'klein/2026/a.webp': 'picture' });
  const file = 'klein/2026/a.webp';
  const names = [await backup(day(1)), await backup(day(2))];
  const [first, second] = names.map((name) => fs.statSync(path.join(imagesPath(path.join(backupDir, name)), file)));
  assert.equal(first!.ino, second!.ino);

  db.close();
  fs.rmSync(imagesPath(dataDir), { recursive: true });
  restoreBackup({ source: path.join(backupDir, names[1]!), dataDir });
  assert.equal(fs.readFileSync(path.join(imagesPath(dataDir), file), 'utf8'), 'picture');
});

test('fails loudly on anything it cannot back up', async (t) => {
  const { dataDir, backupDir, backup } = setup(t);
  fs.symlinkSync('/nowhere', path.join(imagesPath(dataDir), 'link.webp'));
  await assert.rejects(backup(day(1)), /Cannot back up .*link\.webp/);
  assert.deepEqual(listBackups(backupDir), []);
});

test('a failed backup deletes nothing and does not count as one', async (t) => {
  const { dataDir, backupDir, db, backup } = setup(t);
  await backup(day(1));
  db.close();
  fs.writeFileSync(dbPath(dataDir), 'this is not a database, but long enough to look at'.repeat(50));
  await assert.rejects(backup(day(28)));
  assert.deepEqual(listBackups(backupDir), ['2026-01-01T02-30-00Z']);
});

test('restores database and images and moves the current state aside', async (t) => {
  const { dataDir, backupDir, db, add, backup } = setup(t);
  add('Suppentopf');
  writeFiles(imagesPath(dataDir), { 'a.webp': 'picture' });
  const name = await backup(day(1));
  add('Falscher Topf');
  writeFiles(imagesPath(dataDir), { 'b.webp': 'later' });
  db.close();

  const aside = restoreBackup({ source: path.join(backupDir, name), dataDir });
  assert.deepEqual(pots(dataDir), ['Suppentopf']);
  assert.deepEqual(fs.readdirSync(imagesPath(dataDir)), ['a.webp']);
  assert.deepEqual(pots(aside), ['Suppentopf', 'Falscher Topf']);
  assert.deepEqual(fs.readdirSync(imagesPath(aside)).sort(), ['a.webp', 'b.webp']);
});

test('restores over a damaged database, together with its leftover WAL', async (t) => {
  const { dataDir, backupDir, db, add, backup } = setup(t);
  add('Suppentopf');
  const name = await backup(day(1));
  db.close();
  for (const suffix of ['', '-wal', '-shm']) fs.writeFileSync(dbPath(dataDir) + suffix, 'broken');

  const aside = restoreBackup({ source: path.join(backupDir, name), dataDir });
  assert.deepEqual(pots(dataDir), ['Suppentopf']);
  assert.equal(fs.readFileSync(`${dbPath(aside)}-wal`, 'utf8'), 'broken');
});

test('refuses a damaged backup and leaves the data alone', async (t) => {
  const { dataDir, backupDir, add, backup } = setup(t);
  add('Suppentopf');
  const source = path.join(backupDir, await backup(day(1)));
  fs.truncateSync(dbPath(source), 5000);
  assert.throws(() => restoreBackup({ source, dataDir }));
  assert.deepEqual(pots(dataDir), ['Suppentopf']);
});
