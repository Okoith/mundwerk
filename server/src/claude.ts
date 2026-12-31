import Anthropic, { APIConnectionError, APIError } from '@anthropic-ai/sdk';
import { StageError } from './errors.ts';
import { MAX_IMAGE_TOKENS } from './photo-limits.ts';
import { PRICED_MODELS, costOf } from './prices.ts';
import type { Purpose, Tokens, Usage } from './usage.ts';

/** Longer than any recipe takes. After that nobody is waiting any more. */
const TIME_LIMIT = 4 * 60_000;
/** Between tries, in ms. Only for errors that came instead of an answer. */
const PAUSES = [4000, 15_000];
const MAX_PAUSE = 60_000;

export interface Request {
  userId: string | null;
  /** Nobody is waiting for it, so it leaves something of the money for the month to others. */
  isAutomatic?: boolean;
  purpose: Purpose;
  system: string;
  /** What it is about, as data. */
  content: string;
  /** Photos in WebP, as large as they can be read. They go before the text. */
  images?: Buffer[];
  schema: Record<string, unknown>;
  maxTokens: number;
  /** In ms, if it may take longer than usual. */
  timeLimit?: number;
  signal?: AbortSignal | undefined;
}

export interface Answer {
  /** Fits the schema according to the API. Everything else is checked by whoever asked. */
  data: unknown;
  tokens: Tokens;
  /** Millionths of a dollar. */
  cost: number;
  milliseconds: number;
  /** Notes that the paid answer was of no use. */
  reject(code: string): void;
}

export interface ClaudeOptions {
  apiKey: string;
  model: string;
  usage: Usage;
  /** The real API if empty. Tests bring their own. */
  baseURL?: string | undefined;
  pauses?: number[];
  timeLimit?: number;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** Reads the kind of an error, never its message. That one may repeat parts of the recipe. */
function codeOf(error: APIError): string {
  const { status, errorCode } = error;
  if (status === 401 || status === 403) return 'tidy_key_invalid';
  // A limit of our own account is reported as 400 without a code of its own, see
  // https://platform.claude.com/docs/en/api/errors.
  if (status === 402 || errorCode?.includes('spend_limit')) return 'tidy_billing';
  if (status === 404) return 'tidy_model_unknown';
  if (status === 400 || status === 413 || status === 422) return 'tidy_not_accepted';
  return 'tidy_unavailable';
}

const isWorthRepeating = (error: unknown): error is APIError =>
  error instanceof APIError && (error.status === 429 || error.status === 500 || error.status === 529) && codeOf(error) === 'tidy_unavailable';

function pauseOf(error: APIError, fallback: number): number {
  const seconds = Number(error.headers?.get('retry-after'));
  return seconds > 0 ? seconds * 1000 : fallback;
}

/** The paid API. The only place that calls it, and never without an entry in the ledger. */
export class Claude {
  readonly model: string;
  readonly #key: string;
  readonly #usage: Usage;
  readonly #client: Anthropic | undefined;
  readonly #pauses: number[];
  readonly #timeLimit: number;

  constructor({ apiKey, model, usage, baseURL, pauses = PAUSES, timeLimit = TIME_LIMIT }: ClaudeOptions) {
    this.model = model;
    this.#key = apiKey;
    this.#usage = usage;
    this.#pauses = pauses;
    this.#timeLimit = timeLimit;
    // Repeats nothing on its own, that could be paid twice. Logs nothing either.
    if (apiKey) this.#client = new Anthropic({ apiKey, authToken: null, maxRetries: 0, logLevel: 'off', ...(baseURL ? { baseURL } : {}) });
  }

  /** Why it cannot be used at all, for the administration. */
  get problem(): string | undefined {
    if (!this.#key) return 'Der Schlüssel fehlt. Er gehört als ANTHROPIC_API_KEY in die Datei .env auf dem Server.';
    if (!PRICED_MODELS.includes(this.model)) {
      return `Für das Modell „${this.model}“ ist kein Preis hinterlegt. Trag in der Datei .env auf dem Server bei ANTHROPIC_MODEL eines davon ein: ${PRICED_MODELS.join(', ')}.`;
    }
    return undefined;
  }

  /** The most a call can cost. German has about three characters per token, two is on the safe side. */
  maxCost({ system, content, images = [], schema, maxTokens }: Pick<Request, 'system' | 'content' | 'images' | 'schema' | 'maxTokens'>): number {
    const text = Math.ceil((system.length + content.length + JSON.stringify(schema).length) / 2) + 1000;
    return costOf(this.model, { input: text + images.length * MAX_IMAGE_TOKENS, output: maxTokens });
  }

  async ask(request: Request): Promise<Answer> {
    const client = this.#client;
    if (this.problem || !client) throw new StageError('tidy_key_missing');
    const entry = this.#usage.begin(request.userId, request.purpose, this.model, this.maxCost(request), request.isAutomatic);
    const started = performance.now();
    const elapsed = () => Math.round(performance.now() - started);
    const late = AbortSignal.timeout(request.timeLimit ?? this.#timeLimit);
    const signal = request.signal ? AbortSignal.any([request.signal, late]) : late;
    /** From here on it costs something, even if the answer never arrives. */
    let hasBegun = false;
    let message: Anthropic.Message;
    try {
      message = await this.#send(client, request, signal, () => (hasBegun = true));
    } catch (error) {
      const code = late.aborted
        ? 'tidy_slow'
        : request.signal?.aborted
          ? 'interrupted'
          : hasBegun || !(error instanceof APIError)
            ? 'tidy_cut_off'
            : codeOf(error);
      const isFree = !hasBegun && !signal.aborted && (error instanceof APIConnectionError || (error instanceof APIError && error.status !== undefined));
      this.#usage.finish(entry, { error: code, milliseconds: elapsed(), ...(isFree ? { cost: 0 } : {}) });
      console.error(`Claude call failed: ${code}${error instanceof APIError ? `, status ${error.status}, request ${error.requestID}` : ''}`);
      throw new StageError(code);
    }

    const { usage, stop_reason: stop } = message;
    const tokens = {
      input: usage.input_tokens + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0),
      output: usage.output_tokens,
    };
    const cost = costOf(this.model, tokens);
    const milliseconds = elapsed();
    let data: unknown;
    let error: string | undefined;
    if (stop === 'refusal') error = 'tidy_refused';
    else if (stop === 'max_tokens' || stop === 'model_context_window_exceeded') error = 'tidy_incomplete';
    else {
      try {
        if (stop !== 'end_turn') throw new Error(`Stopped with ${stop}`);
        data = JSON.parse(message.content.map((block) => (block.type === 'text' ? block.text : '')).join(''));
        if (!isObject(data)) throw new Error('Not an object');
      } catch {
        error = 'tidy_unusable';
      }
    }
    this.#usage.finish(entry, { tokens, cost, milliseconds, ...(error ? { error } : {}) });
    if (error) throw new StageError(error);
    return { data, tokens, cost, milliseconds, reject: (code) => this.#usage.reject(entry, code) };
  }

  async #send(client: Anthropic, { system, content, images = [], schema, maxTokens }: Request, signal: AbortSignal, onBegin: () => void): Promise<Anthropic.Message> {
    const photos = images.map((image) => ({
      type: 'image' as const,
      source: { type: 'base64' as const, media_type: 'image/webp' as const, data: image.toString('base64') },
    }));
    let hasBegun = false;
    for (let attempt = 0; ; attempt += 1) {
      try {
        // As a stream, because a connection without any traffic gets cut on the way.
        const stream = client.messages.stream(
          {
            model: this.model,
            max_tokens: maxTokens,
            system,
            messages: [{ role: 'user', content: photos.length > 0 ? [...photos, { type: 'text', text: content }] : content }],
            output_config: { effort: 'medium', format: { type: 'json_schema', schema } },
          },
          { signal },
        );
        stream.on('connect', () => {
          hasBegun = true;
          onBegin();
        });
        return await stream.finalMessage();
      } catch (error) {
        const pause = this.#pauses[attempt];
        if (signal.aborted || hasBegun || pause === undefined || !isWorthRepeating(error)) throw error;
        const wait = pauseOf(error, pause);
        if (wait > MAX_PAUSE) throw error;
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, wait);
          signal.addEventListener('abort', () => (clearTimeout(timer), resolve()), { once: true });
        });
        signal.throwIfAborted();
      }
    }
  }
}
