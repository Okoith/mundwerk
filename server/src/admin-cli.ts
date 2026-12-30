// Creates the first admin, or gives an existing one a new start password:
//   docker compose exec app node server/src/admin-cli.ts
import { createInterface } from 'node:readline/promises';
import { config } from './config.ts';
import { openDatabase } from './db.ts';
import { createStartPassword, hashPassword } from './passwords.ts';
import { Users, cleanName } from './users.ts';

async function askName(): Promise<string> {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  // Without this, Ctrl+D would end the script without a word.
  const closed = new Promise<never>((_resolve, reject) => {
    terminal.once('close', () => reject(new Error('Abgebrochen, nichts wurde geändert.')));
  });
  try {
    return cleanName(await Promise.race([terminal.question('Name des Admins: '), closed]));
  } finally {
    terminal.close();
  }
}

async function main(): Promise<void> {
  if (process.argv.length > 2) throw new Error('Bitte ohne weitere Angaben aufrufen. Der Name wird abgefragt.');
  const { db } = openDatabase(config.dataDir, config.migrationsDir);
  try {
    const users = new Users(db);
    const name = await askName();
    const existing = users.byName(name);
    const admins = users.list().filter((user) => user.is_admin === 1);
    // A typo must not leave a second admin behind that nobody knows about.
    if (admins.length > 0 && existing?.is_admin !== 1) {
      throw new Error(
        `Nichts geändert. Admin ist schon: ${admins.map((user) => user.name).join(', ')}. ` +
          'Weitere legst du in der App unter „Verwaltung" fest.',
      );
    }

    const startPassword = createStartPassword();
    const hash = await hashPassword(startPassword);
    if (existing) {
      users.setPassword(existing.id, hash, { isStartPassword: true });
      users.setActive(existing.id, true);
      console.log(`\n${existing.name} hat ein neues Startpasswort. Alte Anmeldungen sind beendet.`);
    } else {
      users.create(name, hash, true);
      console.log(`\n${name} ist jetzt Admin.`);
    }
    console.log(`\nStartpasswort: ${startPassword}\n`);
    console.log('Es wird nur dieses eine Mal gezeigt. Beim ersten Login legst du ein eigenes fest.');
  } finally {
    db.close();
  }
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
