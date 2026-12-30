// Called by scripts/backup.sh and scripts/restore.sh in a short-lived container.
import path from 'node:path';
import { checkBackup, createBackup, restoreBackup } from './backup.ts';

const dataDir = process.env.DATA_DIR || '/data';
const backupDir = process.env.BACKUP_DIR || '/backups';
const [command, name = ''] = process.argv.slice(2);

try {
  if (command === 'create') {
    const created = await createBackup({ dataDir, backupDir, keepDays: Number(process.env.KEEP_DAYS || 14) });
    console.log(`Backup fertig: ${created}`);
  } else if (command === 'check') {
    checkBackup(path.join(backupDir, name));
    console.log(`Backup ist in Ordnung: ${name}`);
  } else if (command === 'restore') {
    const aside = restoreBackup({ source: path.join(backupDir, name), dataDir });
    console.log(`Zurückgespielt: ${name}`);
    console.log(`Der vorherige Stand liegt in data/${path.basename(aside)}`);
  } else {
    throw new Error(`Unknown command: ${command}`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
