import { createApp } from './app.ts';
import { startCleanup } from './cleanup.ts';
import { config, readIngredientNames, readWordList } from './config.ts';
import { openDatabase } from './db.ts';
import { createServices } from './services.ts';
import { ElevenLabs, Whisper } from './speech.ts';

const { db, applied } = openDatabase(config.dataDir, config.migrationsDir);
console.log(applied.length > 0 ? `Migrations applied: ${applied.join(', ')}` : 'Database is up to date');

const services = createServices({
  db,
  dataDir: config.dataDir,
  transcribers: { whisper: new Whisper(config.whisperUrl), elevenlabs: new ElevenLabs(config.elevenLabsKey) },
  wordList: readWordList(),
  claude: config.claude,
  ingredientNames: readIngredientNames(),
  push: { origin: config.origin, gateway: config.pushGateway },
});
const stopCleanup = startCleanup({ db, dataDir: config.dataDir, drafts: services.drafts, originals: services.originals, tidyJobs: services.tidyJobs, shopping: services.shopping });

const server = createApp({
  db,
  dataDir: config.dataDir,
  clientDir: config.clientDir,
  origin: config.origin,
  services,
}).listen(config.port, config.host, (error) => {
  if (error) throw error;
  console.log(`Mundwerk listens on ${config.host}:${config.port}`);
  // Not before. An unfinished recording must not keep the app from starting.
  services.start();
});

function shutdown() {
  stopCleanup();
  const isQuiet = services.stop();
  // Closing the database last folds the WAL back into the main file.
  server.close(async () => {
    await isQuiet;
    db.close();
    process.exit(0);
  });
  // Phones keep connections open, they must not delay a restart.
  server.closeIdleConnections();
  setTimeout(() => server.closeAllConnections(), 5000).unref();
}

process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
