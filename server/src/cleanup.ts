import type { Database } from 'better-sqlite3';
import type { Drafts } from './drafts.ts';
import type { Originals } from './originals.ts';
import { Images } from './images.ts';
import { Recipes } from './recipes.ts';
import type { ShoppingLists } from './shopping.ts';
import type { TidyJobs } from './tidy.ts';

interface CleanupOptions {
  db: Database;
  dataDir: string;
  drafts?: Drafts;
  originals?: Originals;
  tidyJobs?: TidyJobs;
  shopping?: ShoppingLists;
  now?: () => number;
}

/** Empties the trash now and then every hour, however long the server keeps running. */
export function startCleanup({ db, dataDir, drafts, originals, tidyJobs, shopping, now = Date.now }: CleanupOptions): () => void {
  const recipes = new Recipes(db, now);
  const images = new Images(db, dataDir, now);
  const run = () => {
    try {
      const count = recipes.purge();
      if (count > 0) console.log(`Recipes removed for good: ${count}`);
      const unused = images.cleanUp();
      if (unused > 0) console.log(`Unused images removed: ${unused}`);
      const expired = drafts?.cleanUp() ?? 0;
      if (expired > 0) console.log(`Old drafts removed: ${expired}`);
      originals?.cleanUp();
      tidyJobs?.cleanUp();
      shopping?.cleanUp();
    } catch (error) {
      // Tried again in an hour. No reason to take the app down.
      console.error('Cleaning up failed:', error);
    }
  };
  images.clearUploads();
  run();
  const timer = setInterval(run, 60 * 60 * 1000);
  timer.unref();
  return () => clearInterval(timer);
}
