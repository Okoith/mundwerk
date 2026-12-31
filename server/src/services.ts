import type { Database } from 'better-sqlite3';
import { Drafts } from './drafts.ts';
import { Queue } from './queue.ts';
import { Settings } from './settings.ts';
import type { Transcribers, Whisper } from './speech.ts';

export interface ServiceOptions {
  db: Database;
  dataDir: string;
  now?: () => number;
  transcribers: Transcribers & { whisper: Pick<Whisper, 'state'> };
  wordList: string;
  pause?: number;
}

/** What goes on in the background, shared by the routes and the start of the server. */
export function createServices({ db, dataDir, now = Date.now, transcribers, wordList, ...rest }: ServiceOptions) {
  const settings = new Settings(db, now);
  const drafts = new Drafts(db, dataDir, settings, now);
  const queue = new Queue({ drafts, settings, transcribers, wordList, ...rest });
  return { settings, drafts, queue, transcribers, wordList };
}

export type Services = ReturnType<typeof createServices>;
