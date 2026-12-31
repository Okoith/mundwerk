import fs from 'node:fs';
import type { SpeechService } from '../../shared/draft.ts';

/** Why a stage did not work. The texts for people are in drafts.ts. */
export class StageError extends Error {
  readonly code: string;
  /** The service may only be starting. Worth waiting for a moment. */
  readonly isTemporary: boolean;

  constructor(code: string, { isTemporary = false, cause }: { isTemporary?: boolean; cause?: unknown } = {}) {
    super(code, { cause });
    this.code = code;
    this.isTemporary = isTemporary;
  }
}

/** Everything in seconds. */
export interface ListenProgress {
  done: number;
  duration: number;
  elapsed: number;
}

export interface Heard {
  text: string;
  duration: number;
}

/** Recording in, text out. This is all the rest of the app knows about a service. */
export interface Transcriber {
  /** Says why it cannot be used at all. */
  readonly problem?: string | undefined;
  transcribe(file: string, options: { hotwords: string; signal: AbortSignal; onProgress(progress: ListenProgress): void }): Promise<Heard>;
}

export type Transcribers = Record<SpeechService, Transcriber>;

/** Whisper reports every ten seconds, even when it has nothing to say. */
const SILENCE = 60_000;

type WhisperEvent =
  | { type: 'waiting' }
  | { type: 'progress'; done: number; duration: number; seconds: number }
  | { type: 'result'; text: string; duration: number }
  | { type: 'error'; code: string };

const WHISPER_ERRORS: Record<string, string> = { unreadable: 'recording_unreadable', too_long: 'recording_too_long' };

/** Our own container, see whisper/server.py. */
export class Whisper implements Transcriber {
  readonly #url: string;

  constructor(url: string) {
    this.#url = url;
  }

  async transcribe(
    file: string,
    { hotwords, signal, onProgress }: { hotwords: string; signal: AbortSignal; onProgress(progress: ListenProgress): void },
  ): Promise<Heard> {
    const silent = new AbortController();
    let timer = setTimeout(() => silent.abort(), SILENCE);
    try {
      let response: Response;
      try {
        response = await fetch(`${this.#url}/transcribe?${new URLSearchParams({ hotwords })}`, {
          method: 'POST',
          body: await fs.openAsBlob(file),
          signal: AbortSignal.any([signal, silent.signal]),
        });
      } catch (cause) {
        throw new StageError('listening_unavailable', { isTemporary: true, cause });
      }
      if (response.status === 503) throw new StageError('listening_unavailable', { isTemporary: true });
      if (!response.ok || !response.body) throw new StageError('listening_failed');

      let pending = '';
      try {
        for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
          clearTimeout(timer);
          timer = setTimeout(() => silent.abort(), SILENCE);
          const lines = (pending + chunk).split('\n');
          pending = lines.pop()!;
          for (const line of lines) {
            const event = JSON.parse(line) as WhisperEvent;
            if (event.type === 'progress') onProgress({ done: event.done, duration: event.duration, elapsed: event.seconds });
            if (event.type === 'result') return { text: event.text, duration: event.duration };
            if (event.type === 'error') throw new StageError(WHISPER_ERRORS[event.code] ?? 'listening_died');
          }
        }
      } catch (cause) {
        if (cause instanceof StageError) throw cause;
        throw new StageError('listening_died', { cause });
      }
      // Ended without a result: the container was stopped or killed.
      throw new StageError('listening_died');
    } finally {
      clearTimeout(timer);
    }
  }

  /** For the administration. */
  async state(): Promise<'unloaded' | 'loaded' | 'busy' | 'unreachable'> {
    try {
      const response = await fetch(`${this.#url}/health`, { signal: AbortSignal.timeout(3000) });
      const { loaded, busy } = (await response.json()) as { loaded: boolean; busy: boolean };
      return busy ? 'busy' : loaded ? 'loaded' : 'unloaded';
    } catch {
      return 'unreachable';
    }
  }
}

/**
 * The service that people can switch to. Recordings leave the server here and nowhere else.
 * https://elevenlabs.io/docs/api-reference/speech-to-text/convert, looked up on 2026-12-31.
 */
export class ElevenLabs implements Transcriber {
  readonly #key: string;
  readonly #url: string;

  constructor(key: string, url = 'https://api.elevenlabs.io') {
    this.#key = key;
    this.#url = url;
  }

  get problem(): string | undefined {
    return this.#key ? undefined : 'Der Schlüssel fehlt. Er gehört als ELEVENLABS_API_KEY in die Datei .env auf dem Server.';
  }

  async transcribe(file: string, { signal }: { signal: AbortSignal }): Promise<Heard> {
    if (!this.#key) throw new StageError('service_key_missing');
    const body = new FormData();
    body.set('model_id', 'scribe_v3');
    body.set('language_code', 'de');
    body.set('tag_audio_events', 'false');
    body.set('file', await fs.openAsBlob(file), 'aufnahme');
    let response: Response;
    try {
      response = await fetch(`${this.#url}/v1/speech-to-text`, {
        method: 'POST',
        headers: { 'xi-api-key': this.#key },
        body,
        // A repetition would be paid twice, so rather wait long once.
        signal: AbortSignal.any([signal, AbortSignal.timeout(5 * 60_000)]),
      });
    } catch (cause) {
      throw new StageError('service_unavailable', { cause });
    }
    if (response.status === 401 || response.status === 403) throw new StageError('service_key_invalid');
    if (response.status === 400 || response.status === 422) throw new StageError('recording_unreadable');
    if (!response.ok) throw new StageError('service_unavailable');
    const { text, audio_duration_secs: duration } = (await response.json()) as { text?: unknown; audio_duration_secs?: unknown };
    if (typeof text !== 'string') throw new StageError('service_unavailable');
    return { text: text.trim(), duration: typeof duration === 'number' ? duration : 0 };
  }
}
