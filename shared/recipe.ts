// What a recipe may contain. The client checks before sending, the server always.
import { type Amount, checkAmount, isUnit } from './amounts.ts';

export const LIMITS = {
  title: 120,
  description: 500,
  minutes: 10_000,
  portions: 20,
  ingredients: 100,
  ingredientName: 120,
  steps: 60,
  stepText: 2000,
  tags: 12,
  tagName: 24,
} as const;

/** From the design, so that the first recipe already has something to choose from. */
export const SUGGESTED_TAGS = ['Vegetarisch', 'Schnell', 'Asia', 'Heißluftfritteuse', 'Klassiker'];

export const TRASH_DAYS = 30;
export const UNUSED_IMAGE_DAYS = 30;
export const MAX_PHOTO_SIZE = 15 * 1024 * 1024;

export interface Ingredient extends Amount {
  name: string;
}

export interface Step {
  text: string;
  imageId: string | null;
}

/** Everything a person can edit. */
export interface RecipeContent {
  title: string;
  /** May be empty and have several lines. */
  description: string;
  minutes: number | null;
  basePortions: number;
  tags: string[];
  coverImageId: string | null;
  ingredients: Ingredient[];
  steps: Step[];
}

export interface RecipeSummary {
  id: string;
  title: string;
  minutes: number | null;
  coverImageId: string | null;
  tags: string[];
  author: { id: string; name: string };
}

export interface Recipe extends RecipeSummary, RecipeContent {
  updatedAt: string;
  canEdit: boolean;
  isFavorite: boolean;
}

export interface TrashedRecipe extends RecipeSummary {
  daysLeft: number;
}

/** Input that cannot be saved. The message is for the person typing. */
export class InputError extends Error {
  /** "title", "minutes", "ingredient-0", "step-2" ... */
  readonly field: string;

  constructor(field: string, message: string) {
    super(message);
    this.field = field;
  }
}

/** Compares names regardless of case, including umlauts. */
export const textKey = (text: string) => text.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();

function readText(value: unknown, field: string, label: string, max: number, multiline = false): string {
  if (typeof value !== 'string') throw new InputError(field, `${label} fehlt.`);
  const clean = value.normalize('NFC').replace(/\r\n?/g, '\n');
  const text = multiline
    ? clean.replace(/[^\P{Cc}\n]/gu, ' ').trim()
    : clean.replace(/[\p{Cc}\s]+/gu, ' ').trim();
  if (text.length > max) throw new InputError(field, `${label} ist zu lang. Höchstens ${max} Zeichen gehen.`);
  return text;
}

function readList(value: unknown, field: string, label: string, max: number): Record<string, unknown>[] {
  if (!Array.isArray(value)) throw new InputError(field, `${label} fehlen.`);
  if (value.length > max) throw new InputError(field, `Das sind zu viele ${label}. Höchstens ${max} gehen.`);
  return value.map((entry) => (typeof entry === 'object' && entry !== null ? entry : {}));
}

function readWholeNumber(value: unknown, field: string, label: string, max: number): number {
  if (!Number.isInteger(value) || (value as number) < 1 || (value as number) > max) {
    throw new InputError(field, `${label} muss eine ganze Zahl von 1 bis ${max} sein.`);
  }
  return value as number;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const isId = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

function readImage(value: unknown, field: string): string | null {
  if (value == null) return null;
  if (!isId(value)) throw new InputError(field, 'Mit einem Foto stimmt etwas nicht. Entferne es und wähl es noch einmal aus.');
  return value;
}

/**
 * Until version 1.5.0 a recipe had a field for whom it is from. The migration does the
 * same with what was saved, this is for drafts and for apps that are not updated yet.
 */
export function describeOrigin(origin: unknown): string {
  const text = typeof origin === 'string' ? origin.trim() : '';
  if (!text) return '';
  return /^von /i.test(text) ? `V${text.slice(1)}` : `Von ${text}`;
}

/** Cleans up and checks a recipe. Empty lines are dropped, everything else must fit. */
export function parseRecipe(input: unknown): RecipeContent {
  const data = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>;
  const title = readText(data.title, 'title', 'Der Name', LIMITS.title);
  if (!title) throw new InputError('title', 'Gib dem Gericht noch einen Namen.');

  const ingredients = readList(data.ingredients, 'ingredients', 'Zutaten', LIMITS.ingredients).flatMap((entry, index) => {
    const field = `ingredient-${index}`;
    const name = readText(entry.name, field, 'Die Zutat', LIMITS.ingredientName);
    const { unit } = entry;
    const amount = entry.amount ?? null;
    if (!isUnit(unit)) throw new InputError(field, 'Diese Einheit gibt es hier nicht.');
    if (amount !== null) {
      if (typeof amount !== 'number') throw new InputError(field, 'Die Menge ist keine Zahl.');
      try {
        checkAmount(amount);
      } catch (error) {
        throw new InputError(field, (error as Error).message);
      }
    }
    if (!name) {
      if (amount === null) return [];
      throw new InputError(field, 'Bei einer Menge fehlt noch die Zutat.');
    }
    return [{ amount, unit, name }];
  });

  const steps = readList(data.steps, 'steps', 'Schritte', LIMITS.steps).flatMap((entry, index) => {
    const text = readText(entry.text, `step-${index}`, `Schritt ${index + 1}`, LIMITS.stepText, true);
    const imageId = readImage(entry.imageId, `step-${index}`);
    return text || imageId ? [{ text, imageId }] : [];
  });

  if (!Array.isArray(data.tags)) throw new InputError('tags', 'Die Kategorien fehlen.');
  const tags = new Map<string, string>();
  for (const value of data.tags) {
    const name = readText(value, 'tags', 'Die Kategorie', LIMITS.tagName);
    if (name && !tags.has(textKey(name))) tags.set(textKey(name), name);
  }
  if (tags.size > LIMITS.tags) throw new InputError('tags', `Das sind zu viele Kategorien. Höchstens ${LIMITS.tags} gehen.`);

  return {
    title,
    description: readText(
      data.description ?? describeOrigin(data.origin),
      'description',
      'Die Beschreibung',
      LIMITS.description,
      true,
    ),
    minutes: data.minutes == null ? null : readWholeNumber(data.minutes, 'minutes', 'Die Dauer', LIMITS.minutes),
    basePortions: readWholeNumber(data.basePortions, 'portions', 'Die Portionenzahl', LIMITS.portions),
    tags: [...tags.values()],
    coverImageId: readImage(data.coverImageId, 'cover'),
    ingredients,
    steps,
  };
}

/** Whether two versions say the same, however their categories are ordered or written. */
export function sameContent(a: RecipeContent, b: RecipeContent): boolean {
  const comparable = (recipe: RecipeContent) =>
    JSON.stringify([
      recipe.title,
      // Noted on the phone by a version that had another field.
      recipe.description ?? describeOrigin((recipe as { origin?: unknown }).origin),
      recipe.minutes,
      recipe.basePortions,
      recipe.tags.map(textKey).sort(),
      recipe.ingredients.map(({ amount, unit, name }) => [amount, unit, name]),
      // Noted on the phone by a version that had no photos yet.
      recipe.coverImageId ?? null,
      recipe.steps.map(({ text, imageId }) => [text, imageId ?? null]),
    ]);
  return comparable(a) === comparable(b);
}
