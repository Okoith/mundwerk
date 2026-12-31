import type { Database } from 'better-sqlite3';
import { Claude, type ClaudeOptions } from './claude.ts';
import { Drafts } from './drafts.ts';
import { Queue } from './queue.ts';
import { RecipeWriter } from './recipe-writer.ts';
import { Recipes } from './recipes.ts';
import { Settings } from './settings.ts';
import type { Transcribers, Whisper } from './speech.ts';
import { TidyJobs } from './tidy.ts';
import { Usage } from './usage.ts';

export interface ServiceOptions {
  db: Database;
  dataDir: string;
  now?: () => number;
  transcribers: Transcribers & { whisper: Pick<Whisper, 'state'> };
  /** Hints for Whisper. */
  wordList: string;
  claude: Omit<ClaudeOptions, 'usage'>;
  /** Hints for Claude. */
  ingredientNames: string[];
  pause?: number;
}

/** What goes on in the background, shared by the routes and the start of the server. */
export function createServices({ db, dataDir, now = Date.now, transcribers, wordList, claude, ingredientNames, ...rest }: ServiceOptions) {
  const settings = new Settings(db, now);
  const usage = new Usage(db, settings, now);
  const recipes = new Recipes(db, now);
  const writer = new RecipeWriter(new Claude({ ...claude, usage }), ingredientNames, () => recipes.tags());
  const drafts = new Drafts(db, dataDir, settings, now);
  const queue = new Queue({ drafts, settings, transcribers, wordList, writer, ...rest });
  const tidyJobs = new TidyJobs(db, writer, now);
  return {
    settings,
    usage,
    writer,
    drafts,
    queue,
    tidyJobs,
    transcribers,
    wordList,
    start() {
      usage.closeInterrupted();
      queue.start();
      tidyJobs.start();
    },
    async stop() {
      await Promise.all([queue.stop(), tidyJobs.stop()]);
    },
  };
}

export type Services = ReturnType<typeof createServices>;
