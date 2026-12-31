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

/** What a step needs. */
export interface StepIngredient {
  /** Position in the ingredients of the recipe. */
  index: number;
  /** Part of its amount, 1 is all of it. Empty if nobody said how much. */
  share: number | null;
}

export interface Step {
  text: string;
  imageId: string | null;
  /** Empty if nobody said it, then the text is searched, see step-details.ts. */
  ingredients: StepIngredient[];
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
  /** The painted picture. Only shown without a photo. */
  illustrationId: string | null;
  /** One is on its way. The old one stays until then. */
  isPainting: boolean;
  tags: string[];
  author: { id: string; name: string };
}

export interface Recipe extends RecipeSummary, RecipeContent {
  updatedAt: string;
  canEdit: boolean;
  /** Only for those who may do something about it. */
  illustration: { canPaint: boolean; error: string | null } | null;
  isFavorite: boolean;
  /** Photos of the page it was read from, if someone kept them. Below /api/recipes/<id>/originals. */
  originals: string[];
}

export interface TrashedRecipe extends RecipeSummary {
  daysLeft: number;
}

/** A category as admins see it. */
export interface Category {
  id: string;
  name: string;
  recipes: number;
  /** Those in the trash follow along, but nobody sees them. */
  trashed: number;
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

/** Three thirds, each rounded, may be a little more than the whole. */
const SHARE_TOLERANCE = 0.01;

/** `positions` says where an ingredient went after empty lines were dropped, if it is still there. */
function readStepIngredients(value: unknown, field: string, positions: (number | undefined)[], used: Map<number, number>): StepIngredient[] {
  // From an app that does not know them yet. Whether that is allowed is up to the server.
  if (value == null) return [];
  const wrong = new InputError(field, 'Mit den Zutaten dieses Schritts stimmt etwas nicht.');
  const seen = new Set<number>();
  return readList(value, field, 'Zutaten in einem Schritt', LIMITS.ingredients).flatMap((entry) => {
    const { index, share = null } = entry;
    if (!Number.isInteger(index) || (index as number) < 0 || (index as number) >= positions.length || seen.has(index as number)) throw wrong;
    if (share !== null && !(typeof share === 'number' && share > 0 && share <= 1)) throw wrong;
    seen.add(index as number);
    const position = positions[index as number];
    if (position === undefined) return [];
    const total = (used.get(position) ?? 0) + (share ?? 0);
    if (total > 1 + SHARE_TOLERANCE) throw new InputError(field, 'Eine Zutat ist auf die Schritte mit mehr als ihrer ganzen Menge verteilt.');
    used.set(position, total);
    return [{ index: position, share: share === null ? null : Number(share.toFixed(4)) || 0.0001 }];
  });
}

export function readTagName(value: unknown): string {
  return readText(value, 'tags', 'Die Kategorie', LIMITS.tagName);
}

/**
 * Cleans up and checks a recipe. Empty lines are dropped, everything else must fit.
 * Only what is still being written may be without a name.
 */
export function parseRecipe(input: unknown, { needsTitle = true } = {}): RecipeContent {
  const data = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>;
  const title = readText(data.title, 'title', 'Das Feld „Gericht“', LIMITS.title);
  if (!title && needsTitle) throw new InputError('title', 'Trag noch ein, wie das Gericht heißt.');

  const positions: (number | undefined)[] = [];
  let count = 0;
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
      positions.push(undefined);
      if (amount === null) return [];
      throw new InputError(field, 'Bei einer Menge fehlt noch die Zutat.');
    }
    positions.push(count);
    count += 1;
    return [{ amount, unit, name }];
  });

  const used = new Map<number, number>();
  const steps = readList(data.steps, 'steps', 'Schritte', LIMITS.steps).flatMap((entry, index) => {
    const text = readText(entry.text, `step-${index}`, `Schritt ${index + 1}`, LIMITS.stepText, true);
    const imageId = readImage(entry.imageId, `step-${index}`);
    if (!text && !imageId) return [];
    return [{ text, imageId, ingredients: readStepIngredients(entry.ingredients, `step-${index}`, positions, used) }];
  });

  if (!Array.isArray(data.tags)) throw new InputError('tags', 'Die Kategorien fehlen.');
  const tags = new Map<string, string>();
  for (const value of data.tags) {
    const name = readTagName(value);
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
      recipe.steps.map(({ text, imageId, ingredients = [] }) => [text, imageId ?? null, ingredients.map(({ index, share }) => [index, share])]),
    ]);
  return comparable(a) === comparable(b);
}
