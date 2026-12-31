import { MAX_AMOUNT, type Unit, isUnit } from '../../shared/amounts.ts';
import type { DraftResult, Question } from '../../shared/draft.ts';
import { InputError, LIMITS, type Ingredient, type RecipeContent, type StepIngredient, SUGGESTED_TAGS, parseRecipe, textKey } from '../../shared/recipe.ts';
import type { Answer, Claude, Request } from './claude.ts';
import { StageError } from './errors.ts';
import type { Purpose } from './usage.ts';
import { RECORDING_SCHEMA, TIDY_SCHEMA, recordingPrompt, tidyPrompt } from './recipe-prompts.ts';

/*
 * Turns text into a recipe. Claude proposes, this file decides what of it may stay: amounts
 * need a place in the text, amounts and photos of a person are untouchable.
 */

const DEFAULT_PORTIONS = 4;
const MAX_OPEN_QUESTIONS = 3;
const MAX_CORRECTIONS = 10;

type Fields = Record<string, unknown>;
const isFields = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);
const listOf = (value: unknown): Fields[] => (Array.isArray(value) ? value.filter(isFields) : []);
const textOf = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/** Only letters and digits. Claude may set a comma differently when it quotes. */
const plain = (text: string) => ` ${(text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{M}\d]+/gu) ?? []).join(' ')} `;

const contains = (source: string, quote: string) => plain(quote).trim() !== '' && plain(source).includes(plain(quote));

const NUMBER_WORDS: [RegExp, number][] = [
  [/^ein(?:e[mnrs]?|s)?$/, 1],
  [/^zw(?:ei|o)$/, 2],
  ...['drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun', 'zehn', 'elf', 'zwölf'].map((word, index): [RegExp, number] => [new RegExp(`^${word}$`), index + 3]),
  [/^beiden?$/, 2],
  [/^halb/, 0.5],
  [/^viertel/, 0.25],
  [/^dreiviertel$/, 0.75],
  [/^(?:anderthalb|eineinhalb)$/, 1.5],
  [/^zweieinhalb$/, 2.5],
  [/^dreieinhalb$/, 3.5],
];
/** Too many ways to say it. Then it is enough that a number is there at all. */
const LONG_NUMBER = /(?<!\p{L})(?:\p{L}*(?:zehn|zig|ßig|hundert|tausend)\p{L}*|dutzend|drittel|mal|plus|je|paar)(?!\p{L})/iu;

const wordsOf = (text: string) => text.normalize('NFC').toLowerCase().match(/\p{L}+/gu) ?? [];
const hasNumberWord = (text: string) => LONG_NUMBER.test(text) || wordsOf(text).some((word) => NUMBER_WORDS.some(([pattern]) => pattern.test(word)));

/** Whether an amount can be meant by the words it is said to come from. */
function isSaid(amount: number, place: string): boolean {
  if (LONG_NUMBER.test(place)) return true;
  const values = [
    ...numbersIn(place),
    ...wordsOf(place).flatMap((word) => NUMBER_WORDS.filter(([pattern]) => pattern.test(word)).map(([, value]) => value)),
  ];
  // Kilograms and litres may be written as g and ml and the other way round.
  const factors = [1, 1000, 0.001, ...(/pfund/i.test(place) ? [500, 0.5] : [])];
  return values.some((value) => factors.map((factor) => value * factor).some((other) => Math.abs(other - amount) < 0.0005));
}

/** Said on purpose without a number. Asking about it would only be annoying. */
const VAGUE = /(?<!\p{L})(?:etwas|bisschen|bissel|wenig|nach (?:geschmack|belieben|gefühl)|geschmack|schuss|genug|reichlich|ordentlich|viel)(?!\p{L})/iu;

/** What a number in a text may stand for. "1 1/2" is one and a half, "1.500" may be both. */
function numbersIn(text: string): Set<number> {
  const found = new Set<number>();
  const rest = text.normalize('NFC').replace(/(?:(\d+)\s*)?(?:(\d)\s*[/⁄]\s*(\d)|([½¼¾]))/g, (_all, whole, top, bottom, sign) => {
    const part = sign ? { '½': 0.5, '¼': 0.25, '¾': 0.75 }[sign as '½']! : Number(top) / Number(bottom);
    found.add(Number((Number(whole ?? 0) + part).toFixed(3)));
    return ' ';
  });
  for (const [number] of rest.matchAll(/\d+(?:[.,]\d+)*/g)) {
    if (/^\d{1,3}(?:\.\d{3})+$/.test(number)) found.add(Number(number.replaceAll('.', '')));
    else found.add(Number(number.replace(',', '.')) || Number.parseInt(number, 10));
  }
  return found;
}

const readInteger = (value: unknown, max: number): number | null =>
  Number.isInteger(value) && (value as number) >= 1 && (value as number) <= max ? (value as number) : null;

/** An amount only counts with the place it comes from. */
function readAmount({ amount, unit, quote }: Fields, source: string): { amount: number; unit: Unit } | null {
  if (typeof amount !== 'number' || !isUnit(unit)) return null;
  const rounded = Number(amount.toFixed(3));
  if (!(rounded > 0 && rounded <= MAX_AMOUNT)) return null;
  const place = textOf(quote);
  return contains(source, place) && isSaid(rounded, place) ? { amount: rounded, unit } : null;
}

/** Drops what points nowhere. A wrong share is worse than none. */
function readStepIngredients(steps: Fields[], count: number): StepIngredient[][] {
  const totals = new Map<number, number>();
  const read = steps.map((step) => {
    const seen = new Set<number>();
    return listOf(step.ingredients).flatMap(({ index, share }) => {
      if (!Number.isInteger(index) || (index as number) < 0 || (index as number) >= count || seen.has(index as number)) return [];
      seen.add(index as number);
      const part = typeof share === 'number' && share > 0 && share <= 1 ? Number(share.toFixed(4)) : null;
      totals.set(index as number, (totals.get(index as number) ?? 0) + (part ?? 0));
      return [{ index: index as number, share: part || null }];
    });
  });
  return read.map((list) => list.map(({ index, share }) => ({ index, share: totals.get(index)! > 1.01 ? null : share })));
}

/** Checked like everything a person types, but a problem here is not that person's fault. */
function finish(recipe: RecipeContent): RecipeContent {
  try {
    return parseRecipe(recipe, { needsTitle: false });
  } catch (error) {
    if (error instanceof InputError) throw new StageError('tidy_unusable');
    throw error;
  }
}

/** Makes a recipe of what was heard. Exported for tests, like the other one. */
export function readRecording(data: unknown, transcript: string): DraftResult {
  const answer = isFields(data) ? data : {};
  const said = (field: string): unknown => {
    const entry = answer[field];
    return isFields(entry) && contains(transcript, textOf(entry.quote)) ? entry.value : null;
  };

  const missing: string[] = [];
  const kept = listOf(answer.ingredients).map((entry): Ingredient | null => {
    const name = textOf(entry.name).slice(0, LIMITS.ingredientName).trim();
    if (!name) return null;
    const amount = readAmount(entry, transcript);
    const place = textOf(entry.quote);
    const isVague = VAGUE.test(place) && contains(transcript, place);
    if (!amount && !isVague) missing.push(name);
    return { name, ...(amount ?? { amount: null, unit: 'g' }) };
  });
  const rawSteps = listOf(answer.steps);
  const assigned = readStepIngredients(rawSteps, kept.length);
  const steps = rawSteps
    .map((entry, position) => ({
      text: textOf(entry.text),
      imageId: null,
      ingredients: assigned[position]!.filter(({ index }) => kept[index]),
      quote: contains(transcript, textOf(entry.quote)) ? textOf(entry.quote) : null,
    }))
    .filter(({ text }) => text);

  const title = textOf(answer.title).slice(0, LIMITS.title).trim();
  const portions = readInteger(said('portions'), LIMITS.portions);
  const tags = Array.isArray(answer.tags) ? answer.tags.map(textOf).filter((tag) => tag && tag.length <= LIMITS.tagName) : [];
  const recipe = finish({
    title,
    description: textOf(said('description')).slice(0, LIMITS.description),
    minutes: readInteger(said('minutes'), LIMITS.minutes),
    basePortions: portions ?? DEFAULT_PORTIONS,
    tags: tags.slice(0, LIMITS.tags),
    coverImageId: null,
    ingredients: kept.map((entry) => entry ?? { amount: null, unit: 'g', name: '' }),
    steps: steps.map(({ quote: _quote, ...step }) => step),
  });
  // Nothing at all is no recipe. The person then goes on with what was heard.
  if (recipe.ingredients.length === 0 && recipe.steps.length === 0) throw new StageError('tidy_no_recipe');

  const all = [recipe.title, recipe.description, ...recipe.ingredients.map(({ name }) => name), ...recipe.steps.map((step) => step.text)].join('\n');
  const seen = new Set<string>();
  const corrections = listOf(answer.corrections).flatMap((entry): Question[] => {
    const [heard, understood] = [textOf(entry.heard), textOf(entry.understood)];
    const key = textKey(understood);
    if (!heard || !understood || key === textKey(heard) || seen.has(key)) return [];
    if (!contains(transcript, heard) || !all.toLowerCase().includes(understood.toLowerCase())) return [];
    seen.add(key);
    return [{ kind: 'misheard', heard, understood }];
  });
  const open = (Array.isArray(answer.questions) ? answer.questions : []).map(textOf).filter((text) => text && text.length <= 300);
  return {
    recipe,
    quotes: steps.map(({ quote }) => quote),
    questions: [
      ...(answer.titleWasSaid === false && title ? [{ kind: 'title' } as const] : []),
      ...(portions === null ? [{ kind: 'portions' } as const] : []),
      ...(missing.length > 0 ? [{ kind: 'amounts', names: missing } as const] : []),
      ...corrections.slice(0, MAX_CORRECTIONS),
      ...open.slice(0, MAX_OPEN_QUESTIONS).map((text) => ({ kind: 'open', text }) as const),
    ],
  };
}

/** Refuses a proposal that would change what a person has entered. */
function refuse(why: string): never {
  // Without any content. Helps to tell a bad prompt from a check that is too strict.
  console.error(`Proposal refused: ${why}`);
  throw new StageError('tidy_unsafe');
}

/** "1. Zwiebeln schneiden": the number is none that has to stay. */
const withoutNumbering = (text: string) => text.replace(/^\s*\d+\s*[.)]\s+/gm, '');

export function readTidied(data: unknown, input: RecipeContent): RecipeContent {
  const answer = isFields(data) ? data : {};
  const source = [input.title, input.description, ...input.ingredients.map(({ name }) => name), ...input.steps.map(({ text }) => withoutNumbering(text))].join('\n');

  const rawIngredients = listOf(answer.ingredients);
  const ingredients = rawIngredients.map((entry): Ingredient => {
    const name = textOf(entry.name);
    if (!name) refuse('ingredient without a name');
    const found = readAmount(entry, source);
    if (entry.from === null) return { name, ...(found ?? { amount: null, unit: 'g' }) };
    const own = input.ingredients[entry.from as number];
    if (!own) return refuse('unknown ingredient');
    if (own.amount !== null) {
      if (entry.amount !== own.amount || entry.unit !== own.unit) refuse('changed amount');
      return { name, amount: own.amount, unit: own.unit };
    }
    // Someone has chosen a unit before the amount. That one stays.
    if (!found || (own.unit !== 'g' && own.unit !== found.unit)) return { name, amount: null, unit: own.unit };
    return { name, ...found };
  });
  for (const index of input.ingredients.keys()) {
    if (rawIngredients.filter(({ from }) => from === index).length !== 1) refuse('lost or doubled ingredient');
  }

  const rawSteps = listOf(answer.steps);
  const origins = rawSteps.map(({ from }) => (Array.isArray(from) ? from : []) as unknown[]);
  if (origins.some((from) => from.length === 0 || from.some((index) => !input.steps[index as number]))) refuse('unknown step');
  const assigned = readStepIngredients(rawSteps, ingredients.length);
  const steps = rawSteps.map((entry, position) => {
    const [first] = origins[position] as number[];
    const own = input.steps[first!]!;
    // The photo comes from the original and never from the answer.
    if (!own.imageId) return { text: textOf(entry.text), imageId: null, ingredients: assigned[position]! };
    return { text: own.text ? textOf(entry.text) : '', imageId: own.imageId, ingredients: assigned[position]! };
  });
  input.steps.forEach(({ imageId, text }, index) => {
    const places = origins.filter((from) => from.includes(index));
    if (places.length === 0) refuse('lost step');
    if (imageId && (places.length !== 1 || places[0]!.length !== 1)) refuse('step with a photo merged or split');
    if (imageId && text && !steps[origins.indexOf(places[0]!)]!.text) refuse('step with a photo lost its text');
  });
  if (steps.some(({ text, imageId }) => !text && !imageId)) refuse('empty step');

  const minutes = isFields(answer.minutes) && contains(source, textOf(answer.minutes.quote)) ? readInteger(answer.minutes.value, LIMITS.minutes) : null;
  const recipe = finish({
    ...input,
    title: input.title || textOf(answer.title).slice(0, LIMITS.title).trim(),
    description: input.description && (textOf(answer.description) || input.description),
    minutes: input.minutes ?? minutes,
    ingredients,
    steps,
  });

  // Amounts, times and temperatures in the texts: none may be lost, changed or added.
  const before = numbersIn(source);
  const written = [recipe.title, recipe.description, ...recipe.ingredients.map(({ name }) => name), ...recipe.steps.map(({ text }) => text)].join('\n');
  const moved = [recipe.minutes, ...recipe.ingredients.map(({ amount }) => amount)].filter((value) => value !== null);
  const after = new Set([...numbersIn(written), ...moved, ...moved.map((value) => Number((value * 1000).toFixed(3))), ...moved.map((value) => value / 1000)]);
  for (const number of before) if (!after.has(number)) refuse('lost number');
  const hasWords = hasNumberWord(source);
  for (const number of numbersIn(written)) if (!before.has(number) && !(hasWords && number <= 12)) refuse('new number');
  return recipe;
}

export interface Written<T> {
  result: T;
  answer: Answer;
}

/** Asks Claude and checks the answer. */
export class RecipeWriter {
  readonly claude: Claude;
  readonly #names: string;
  readonly #tags: () => string[];

  /** `names` are the known ingredients, `tags` the categories in use. */
  constructor(claude: Claude, names: string[], tags: () => string[]) {
    this.claude = claude;
    this.#names = names.join(', ');
    this.#tags = tags;
  }

  get problem(): string | undefined {
    return this.claude.problem;
  }

  fromTranscript(transcript: string, userId: string | null, signal?: AbortSignal, purpose: Purpose = 'recording'): Promise<Written<DraftResult>> {
    const known = this.#tags();
    const categories = [...known, ...SUGGESTED_TAGS.filter((tag) => !known.some((other) => textKey(other) === textKey(tag)))];
    const request: Request = {
      userId,
      purpose,
      signal,
      system: recordingPrompt(this.#names),
      // As JSON, so that no text can pretend to end here.
      content: JSON.stringify({ categories, transcript }),
      schema: RECORDING_SCHEMA,
      maxTokens: tokensFor(transcript),
    };
    return this.#write(request, (data) => readRecording(data, transcript));
  }

  tidy(input: RecipeContent, userId: string | null, signal?: AbortSignal, purpose: Purpose = 'tidy'): Promise<Written<RecipeContent>> {
    const { title, description, minutes, ingredients, steps } = input;
    const content = JSON.stringify({
      title,
      description,
      minutes,
      ingredients: ingredients.map(({ name, amount, unit }) => ({ name, amount, unit })),
      steps: steps.map(({ text, imageId }) => ({ text, hasPhoto: imageId !== null })),
    });
    const request: Request = { userId, purpose, signal, system: tidyPrompt(this.#names), content, schema: TIDY_SCHEMA, maxTokens: tokensFor(content) };
    return this.#write(request, (data) => readTidied(data, input));
  }

  async #write<T>(request: Request, read: (data: unknown) => T): Promise<Written<T>> {
    const answer = await this.claude.ask(request);
    try {
      return { result: read(answer.data), answer };
    } catch (error) {
      answer.reject(error instanceof StageError ? error.code : 'unknown');
      throw error;
    }
  }
}

/** The answer contains the text about twice, and Claude thinks before it writes. */
const tokensFor = (text: string) => Math.min(8000 + 2 * text.length, 32_000);
