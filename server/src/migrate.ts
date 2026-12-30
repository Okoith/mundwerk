import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Database } from 'better-sqlite3';

interface Migration {
  number: number;
  name: string;
  sql: string;
  checksum: string;
}

interface AppliedMigration {
  number: number;
  name: string;
  checksum: string;
}

const FILE_PATTERN = /^(\d{3})-[a-z0-9-]+\.sql$/;

function readMigrations(dir: string): Migration[] {
  const migrations = fs
    .readdirSync(dir)
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .map((name) => {
      const match = FILE_PATTERN.exec(name);
      if (!match) throw new Error(`Migration file name is not valid: ${name}`);
      const sql = fs.readFileSync(path.join(dir, name), 'utf8');
      const checksum = createHash('sha256').update(sql).digest('hex');
      return { number: Number(match[1]), name, sql, checksum };
    });

  migrations.forEach((migration, index) => {
    if (migration.number !== index + 1) {
      throw new Error(`Migrations must be numbered without gaps or duplicates: ${migration.name}`);
    }
  });
  return migrations;
}

/** Applies all pending migrations and returns the names of those that ran. */
export function migrate(db: Database, dir: string): string[] {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      number INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      checksum TEXT NOT NULL,
      applied_at TEXT NOT NULL
    ) STRICT
  `);

  const migrations = readMigrations(dir);
  const applied = db
    .prepare<[], AppliedMigration>('SELECT number, name, checksum FROM schema_migrations ORDER BY number')
    .all();

  for (const old of applied) {
    const known = migrations[old.number - 1];
    // Happens when an older app version meets a newer database. Starting anyway
    // could damage data the old version knows nothing about.
    if (!known) throw new Error(`Database is newer than this app version: ${old.name} is unknown`);
    if (known.checksum !== old.checksum) {
      throw new Error(`Migration ${old.name} was changed after it had been applied`);
    }
  }

  const record = db.prepare(
    'INSERT INTO schema_migrations (number, name, checksum, applied_at) VALUES (?, ?, ?, ?)',
  );
  const pending = migrations.slice(applied.length);

  // Rebuilding a table needs foreign keys off, and SQLite ignores that pragma inside
  // a transaction. The check before the commit makes up for it.
  db.pragma('foreign_keys = OFF');
  try {
    for (const migration of pending) {
      db.transaction(() => {
        db.exec(migration.sql);
        const violations = db.pragma('foreign_key_check') as unknown[];
        if (violations.length > 0) {
          throw new Error(`Migration ${migration.name} leaves broken foreign keys`);
        }
        record.run(migration.number, migration.name, migration.checksum, new Date().toISOString());
      }).immediate();
    }
  } finally {
    db.pragma('foreign_keys = ON');
  }
  return pending.map((migration) => migration.name);
}
