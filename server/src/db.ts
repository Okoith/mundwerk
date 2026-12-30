import fs from 'node:fs';
import Database from 'better-sqlite3';
import { migrate } from './migrate.ts';
import { dbPath, imagesPath } from './paths.ts';

export function openDatabase(dataDir: string, migrationsDir: string) {
  fs.mkdirSync(imagesPath(dataDir), { recursive: true });
  const db = new Database(dbPath(dataDir));
  try {
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    // The nightly backup reads the same file from another process.
    db.pragma('busy_timeout = 5000');
    const applied = migrate(db, migrationsDir);
    return { db, applied };
  } catch (error) {
    db.close();
    throw error;
  }
}
