import { createApp } from './app.ts';
import { config } from './config.ts';
import { openDatabase } from './db.ts';
import { startTrashCleanup } from './recipes.ts';

const { db, applied } = openDatabase(config.dataDir, config.migrationsDir);
console.log(applied.length > 0 ? `Migrations applied: ${applied.join(', ')}` : 'Database is up to date');

const stopTrashCleanup = startTrashCleanup(db);

const server = createApp({
  db,
  clientDir: config.clientDir,
  origin: config.origin,
}).listen(config.port, config.host, (error) => {
  if (error) throw error;
  console.log(`Mundwerk listens on ${config.host}:${config.port}`);
});

function shutdown() {
  stopTrashCleanup();
  // Closing the database last folds the WAL back into the main file.
  server.close(() => {
    db.close();
    process.exit(0);
  });
  // Phones keep connections open, they must not delay a restart.
  server.closeIdleConnections();
  setTimeout(() => server.closeAllConnections(), 5000).unref();
}

process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
