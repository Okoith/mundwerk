import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { DB_FILE, IMAGES_DIR, dbPath, imagesPath } from './paths.ts';

// 2026-12-30T02-30-00Z, sorts by time and is valid on every file system.
const NAME_PATTERN = /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\dZ$/;
const PARTIAL_PREFIX = '.partial-';
const DAY = 24 * 60 * 60 * 1000;

const nameFor = (date: Date) => date.toISOString().replace(/\.\d+Z$/, 'Z').replaceAll(':', '-');
const dateFor = (name: string) => new Date(name.replace(/T(\d\d)-(\d\d)-/, 'T$1:$2:'));

/** Names of all finished backups, oldest first. */
export function listBackups(backupDir: string): string[] {
  return fs
    .readdirSync(backupDir)
    .filter((name) => NAME_PATTERN.test(name))
    .sort();
}

/** Throws unless the database of this backup is complete and readable. */
export function checkBackup(dir: string): void {
  const db = new Database(dbPath(dir), { readonly: true, fileMustExist: true });
  try {
    const result = db.pragma('integrity_check', { simple: true });
    if (result !== 'ok') throw new Error(`Database in ${dir} is damaged: ${result}`);
    db.prepare('SELECT count(*) FROM schema_migrations').get();
  } finally {
    db.close();
  }
}

// Copying a timestamp loses its last digits, so only whole seconds can be compared.
const seconds = (stat: fs.Stats) => Math.floor(stat.mtimeMs / 1000);

function copyImages(source: string, target: string, previous: string | undefined): void {
  fs.mkdirSync(target, { recursive: true });
  if (!fs.existsSync(source)) return;
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    const from = path.join(source, entry.name);
    const to = path.join(target, entry.name);
    if (entry.isDirectory()) {
      copyImages(from, to, previous && path.join(previous, entry.name));
      continue;
    }
    // Better no backup than one that silently lacks something.
    if (!entry.isFile()) throw new Error(`Cannot back up ${from}: neither a file nor a folder`);
    const stat = fs.statSync(from, { throwIfNoEntry: false });
    // Deleted since the directory was read. The app keeps running meanwhile.
    if (!stat) continue;

    // Images never change once saved. Hard links to yesterday's copy keep 14 backups
    // from taking 14 times the space.
    const old = previous && path.join(previous, entry.name);
    const oldStat = old ? fs.statSync(old, { throwIfNoEntry: false }) : undefined;
    if (old && oldStat && oldStat.size === stat.size && seconds(oldStat) === seconds(stat)) {
      fs.linkSync(old, to);
    } else {
      fs.copyFileSync(from, to);
      fs.utimesSync(to, seconds(stat), seconds(stat));
    }
  }
}

interface BackupOptions {
  dataDir: string;
  backupDir: string;
  keepDays: number;
  now?: Date;
}

/** Creates a backup, removes the ones that are too old and returns the new name. */
export async function createBackup({ dataDir, backupDir, keepDays, now = new Date() }: BackupOptions) {
  if (!Number.isInteger(keepDays) || keepDays < 1) throw new Error('keepDays must be a whole number from 1');
  for (const name of fs.readdirSync(backupDir)) {
    // Left behind by a run that was cut off.
    if (name.startsWith(PARTIAL_PREFIX)) fs.rmSync(path.join(backupDir, name), { recursive: true });
  }

  const name = nameFor(now);
  const target = path.join(backupDir, name);
  if (fs.existsSync(target)) throw new Error(`Backup ${name} already exists`);
  const previous = listBackups(backupDir).at(-1);
  const partial = path.join(backupDir, PARTIAL_PREFIX + name);
  fs.mkdirSync(partial);

  // The database goes first: an image added in between is only surplus, but the
  // database must never point to an image the backup does not have.
  const db = new Database(dbPath(dataDir), { fileMustExist: true, timeout: 10_000 });
  try {
    // All pages in one step, so writes by the app cannot restart the copy.
    await db.backup(dbPath(partial), { progress: () => Number.MAX_SAFE_INTEGER });
  } finally {
    db.close();
  }
  // Without WAL the copy is one self-contained file, readable from a read-only mount.
  const copy = new Database(dbPath(partial));
  copy.pragma('journal_mode = DELETE');
  copy.close();
  checkBackup(partial);

  copyImages(imagesPath(dataDir), imagesPath(partial), previous && imagesPath(path.join(backupDir, previous)));
  // Only a finished backup gets its real name.
  fs.renameSync(partial, target);

  const oldest = now.getTime() - keepDays * DAY;
  for (const old of listBackups(backupDir)) {
    if (old !== name && dateFor(old).getTime() < oldest) {
      fs.rmSync(path.join(backupDir, old), { recursive: true });
    }
  }
  return name;
}

interface RestoreOptions {
  source: string;
  dataDir: string;
  now?: Date;
}

/**
 * Replaces database and images. The app must be stopped. The current state is moved
 * aside untouched, because a restore is often needed when it is already damaged.
 * Returns the folder it went to.
 */
export function restoreBackup({ source, dataDir, now = new Date() }: RestoreOptions): string {
  checkBackup(source);
  const incoming = path.join(dataDir, '.restore');
  fs.rmSync(incoming, { recursive: true, force: true });
  fs.mkdirSync(incoming, { recursive: true });
  fs.copyFileSync(dbPath(source), dbPath(incoming));
  fs.cpSync(imagesPath(source), imagesPath(incoming), { recursive: true, preserveTimestamps: true });
  checkBackup(incoming);

  const aside = path.join(dataDir, `vor-restore-${nameFor(now)}`);
  fs.mkdirSync(aside);
  // The WAL files belong to the old database and would corrupt the restored one.
  const moves = [DB_FILE, `${DB_FILE}-wal`, `${DB_FILE}-shm`, IMAGES_DIR]
    .filter((name) => fs.existsSync(path.join(dataDir, name)))
    .map((name) => [path.join(dataDir, name), path.join(aside, name)] as const);
  moves.push([dbPath(incoming), dbPath(dataDir)], [imagesPath(incoming), imagesPath(dataDir)]);

  const done: (typeof moves)[number][] = [];
  try {
    for (const move of moves) {
      fs.renameSync(...move);
      done.push(move);
    }
  } catch (error) {
    for (const [from, to] of done.reverse()) fs.renameSync(to, from);
    throw error;
  }
  fs.rmdirSync(incoming);
  return aside;
}
