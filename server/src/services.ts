import type { Database } from 'better-sqlite3';
import { createShop } from '../../shared/shopping.ts';
import { Claude, type ClaudeOptions } from './claude.ts';
import { readIngredients } from './config.ts';
import { Drafts } from './drafts.ts';
import { Illustrations } from './illustrations.ts';
import { Images } from './images.ts';
import { Originals } from './originals.ts';
import { Painter } from './painter.ts';
import { Queue } from './queue.ts';
import { RecipeWriter } from './recipe-writer.ts';
import { Recipes } from './recipes.ts';
import { Settings } from './settings.ts';
import { ShoppingLists } from './shopping.ts';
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
  /** How long a picture waits for something more important. */
  patience?: number;
}

/** What goes on in the background, shared by the routes and the start of the server. */
export function createServices({ db, dataDir, now = Date.now, transcribers, wordList, claude, ingredientNames, patience, ...rest }: ServiceOptions) {
  const settings = new Settings(db, now);
  const usage = new Usage(db, settings, now);
  const recipes = new Recipes(db, now);
  const api = new Claude({ ...claude, usage });
  const writer = new RecipeWriter(api, ingredientNames, () => recipes.tags());
  const originals = new Originals(db, dataDir, recipes, now);
  const drafts = new Drafts(db, dataDir, settings, originals, now);
  const queue = new Queue({ drafts, settings, transcribers, wordList, writer, ...rest });
  const tidyJobs = new TidyJobs(db, writer, now);
  const illustrations = new Illustrations({
    db,
    recipes,
    images: new Images(db, dataDir, now),
    painter: new Painter(api),
    settings,
    now,
    isBusy: () => Boolean(drafts.next()) || tidyJobs.isBusy,
    ...(patience === undefined ? {} : { patience }),
  });
  return {
    settings,
    usage,
    writer,
    drafts,
    originals,
    queue,
    tidyJobs,
    illustrations,
    shopping: new ShoppingLists(db, recipes, createShop(readIngredients()), now),
    transcribers,
    wordList,
    start() {
      usage.closeInterrupted();
      queue.start();
      tidyJobs.start();
      illustrations.start();
    },
    async stop() {
      await Promise.all([queue.stop(), tidyJobs.stop(), illustrations.stop()]);
    },
  };
}

export type Services = ReturnType<typeof createServices>;
