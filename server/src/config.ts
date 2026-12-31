import fs from 'node:fs';
import path from 'node:path';
import { parseIngredients } from '../../shared/ingredient-list.ts';

const root = path.resolve(import.meta.dirname, '../..');

function readPort(value: string | undefined): number {
  const port = Number(value || 3001);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`PORT is not a valid port: ${value}`);
  }
  return port;
}

export const config = {
  port: readPort(process.env.PORT),
  // Loopback by default, so a start outside Docker is never reachable from the network.
  host: process.env.HOST || '127.0.0.1',
  // The address people type in. Changing requests from any other origin are refused.
  // The default is the Vite dev server, docker-compose.yml sets the real one.
  origin: process.env.PUBLIC_ORIGIN || 'http://localhost:5173',
  dataDir: path.resolve(process.env.DATA_DIR || path.join(root, 'data')),
  migrationsDir: path.join(root, 'server/migrations'),
  clientDir: path.join(root, 'client/dist'),
  whisperUrl: process.env.WHISPER_URL || 'http://127.0.0.1:8000',
  // Only set by tests, which must never send a real notification.
  pushGateway: process.env.PUSH_GATEWAY || undefined,
  // Never logged and never sent to the client, not even in part.
  elevenLabsKey: process.env.ELEVENLABS_API_KEY || '',
  claude: {
    apiKey: process.env.ANTHROPIC_API_KEY || '',
    model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-6',
    // Only set by tests, which must never reach the paid API.
    baseURL: process.env.ANTHROPIC_BASE_URL || undefined,
  },
};

/** Hints for the speech recognition, one line separated by commas. */
export const readWordList = () => fs.readFileSync(path.join(root, 'daten/whisper-kurzliste.txt'), 'utf8').replace(/\s+/g, ' ').trim();

export const readIngredients = () => parseIngredients(fs.readFileSync(path.join(root, 'daten/zutaten.csv'), 'utf8'));
/** Hints for Claude, so that the same ingredient always gets the same name. */
export const readIngredientNames = () => readIngredients().map(({ name }) => name);
