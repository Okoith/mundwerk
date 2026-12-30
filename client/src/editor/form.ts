import { type Unit, amountText, parseAmount } from '../../../shared/amounts.ts';
import { InputError, type RecipeContent, parseRecipe } from '../../../shared/recipe.ts';

/** Rows keep their key while they move, so React moves the field instead of its text. */
export interface IngredientRow {
  key: string;
  amount: string;
  unit: Unit;
  name: string;
}

/** A photo in the form. Without an id it still has to be uploaded, see usePhotoUploads.ts. */
export interface Photo {
  key: string;
  imageId: string | null;
}

export interface StepRow {
  key: string;
  text: string;
  photo: Photo | null;
}

/** What is in the fields, valid or not. */
export interface Form {
  title: string;
  description: string;
  minutes: string;
  portions: number;
  tags: string[];
  cover: Photo | null;
  ingredients: IngredientRow[];
  steps: StepRow[];
}

export const newKey = () => crypto.randomUUID();
export const newIngredient = (): IngredientRow => ({ key: newKey(), amount: '', unit: 'g', name: '' });
export const newStep = (): StepRow => ({ key: newKey(), text: '', photo: null });

const savedPhoto = (imageId: string | null): Photo | null => (imageId ? { key: newKey(), imageId } : null);

export const emptyForm = (): Form => ({
  title: '',
  description: '',
  minutes: '',
  portions: 4,
  tags: [],
  cover: null,
  ingredients: [newIngredient()],
  steps: [newStep()],
});

export const toForm = (recipe: RecipeContent): Form => ({
  title: recipe.title,
  description: recipe.description,
  minutes: recipe.minutes === null ? '' : String(recipe.minutes),
  portions: recipe.basePortions,
  tags: recipe.tags,
  cover: savedPhoto(recipe.coverImageId),
  ingredients: recipe.ingredients.map(({ amount, unit, name }) => ({ key: newKey(), amount: amountText(amount), unit, name })),
  steps: recipe.steps.map(({ text, imageId }) => ({ key: newKey(), text, photo: savedPhoto(imageId) })),
});

/** Throws an InputError that names the field to look at. */
export function readForm(form: Form): RecipeContent {
  const ingredients = form.ingredients.map(({ amount, unit, name }, index) => {
    try {
      return { amount: parseAmount(amount), unit, name };
    } catch (error) {
      throw new InputError(`ingredient-${index}`, (error as Error).message);
    }
  });
  const minutes = form.minutes.trim();
  if (minutes && !/^\d+$/.test(minutes)) {
    throw new InputError('minutes', 'Schreib die Dauer als ganze Zahl in Minuten, zum Beispiel 90.');
  }
  return parseRecipe({
    title: form.title,
    description: form.description,
    minutes: minutes ? Number(minutes) : null,
    basePortions: form.portions,
    tags: form.tags,
    coverImageId: form.cover?.imageId ?? null,
    ingredients,
    steps: form.steps.map(({ text, photo }) => ({ text, imageId: photo?.imageId ?? null })),
  });
}

/** Every photo in the form, wherever it belongs. */
export const photosOf = ({ cover, steps }: Form): Photo[] => [cover, ...steps.map(({ photo }) => photo)].filter((photo) => photo !== null);

const photoName = (photo: Photo | null) => photo && (photo.imageId ?? photo.key);

export function sameForm(a: Form, b: Form): boolean {
  // An untouched row is not worth asking about.
  const comparable = ({ ingredients, steps, ...rest }: Form) =>
    JSON.stringify([
      [rest.title, rest.description, rest.minutes, rest.portions, rest.tags, photoName(rest.cover)],
      ingredients.filter(({ amount, name }) => amount || name).map(({ amount, unit, name }) => [amount, unit, name]),
      steps.filter(({ text, photo }) => text || photo).map(({ text, photo }) => [text, photoName(photo)]),
    ]);
  return comparable(a) === comparable(b);
}
