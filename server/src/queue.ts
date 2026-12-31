import fs from 'node:fs';
import { type DraftResult, textToRecipe } from '../../shared/draft.ts';
import type { DraftRow, Drafts } from './drafts.ts';
import type { Settings } from './settings.ts';
import { StageError, type Transcribers } from './speech.ts';

/** More interruptions than this are no coincidence. */
const MAX_ATTEMPTS = 3;
/** Whisper needs a moment after a start of the server. */
const TRIES = 7;

interface QueueOptions {
  drafts: Drafts;
  settings: Settings;
  transcribers: Transcribers;
  /** Hints for Whisper, separated by commas. */
  wordList: string;
  /** Between two tries while a service is not there. Shorter in tests. */
  pause?: number;
}

/**
 * Turns recordings into recipes, always one at a time. Every step is noted before it
 * begins, so after a restart it simply goes on with the oldest unfinished one.
 */
export class Queue {
  readonly #options: QueueOptions;
  #running: { id: string; stop: AbortController } | undefined;
  #loop: Promise<void> | undefined;
  #isStopped = true;

  constructor(options: QueueOptions) {
    this.#options = options;
    options.drafts.onNew = () => this.wake();
    options.drafts.onRemoved = (id) => {
      if (this.#running?.id === id) this.#running.stop.abort();
    };
  }

  start(): void {
    this.#isStopped = false;
    this.wake();
  }

  /** The interrupted job stays as it is and goes on after the next start. */
  async stop(): Promise<void> {
    this.#isStopped = true;
    this.#running?.stop.abort();
    await this.#loop;
  }

  wake(): void {
    if (this.#isStopped || this.#loop) return;
    this.#loop = this.#work().finally(() => {
      this.#loop = undefined;
      // Something may have arrived after the last look.
      if (!this.#isStopped && this.#options.drafts.next()) this.wake();
    });
  }

  async #work(): Promise<void> {
    for (let row; !this.#isStopped && (row = this.#options.drafts.next()); ) {
      const stop = new AbortController();
      this.#running = { id: row.id, stop };
      try {
        await this.#process(row, stop.signal);
      } catch (error) {
        // Discarded or shutting down. In both cases nobody wants to know.
        if (stop.signal.aborted) continue;
        const code = error instanceof StageError ? error.code : 'unknown';
        if (code === 'unknown') console.error('Draft failed:', error);
        else console.error(`Draft failed: ${code}`);
        this.#options.drafts.fail(row.id, code);
      } finally {
        this.#running = undefined;
      }
    }
  }

  async #process(row: DraftRow, signal: AbortSignal): Promise<void> {
    const { drafts } = this.#options;
    let { transcript } = row;
    if (!transcript) {
      if (drafts.begin(row.id, 'transcribing') > MAX_ATTEMPTS) throw new StageError('interrupted');
      transcript = await this.#listen(row, signal);
      signal.throwIfAborted();
      if (!transcript) throw new StageError('nothing_heard');
      drafts.setTranscript(row.id, transcript);
    }
    if (drafts.begin(row.id, 'structuring') > MAX_ATTEMPTS) throw new StageError('interrupted');
    const result = await this.#structure(transcript);
    signal.throwIfAborted();
    drafts.finish(row.id, result);
  }

  async #listen(row: DraftRow, signal: AbortSignal): Promise<string> {
    const { drafts, settings, transcribers, wordList, pause = 10_000 } = this.#options;
    const file = drafts.audioPath(row);
    if (!fs.existsSync(file)) throw new StageError('recording_gone');
    const hotwords = settings.get('useWordList') ? wordList : '';
    for (let attempt = 1; ; attempt += 1) {
      try {
        const { text } = await transcribers[row.service].transcribe(file, {
          hotwords,
          signal,
          onProgress: (progress) => drafts.setProgress(row.id, progress),
        });
        return text.trim();
      } catch (error) {
        const isWorthWaiting = error instanceof StageError && error.isTemporary && attempt < TRIES;
        if (signal.aborted || !isWorthWaiting) throw error;
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, pause);
          signal.addEventListener('abort', () => (clearTimeout(timer), resolve()), { once: true });
        });
        signal.throwIfAborted();
      }
    }
  }

  async #structure(transcript: string): Promise<DraftResult> {
    return { recipe: textToRecipe(transcript) };
  }
}
