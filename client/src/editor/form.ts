import { type Unit, amountText, parseAmount } from '../../../shared/amounts.ts';
import { InputError, type RecipeContent, parseRecipe } from '../../../shared/recipe.ts';

/** Rows keep their key while they move, so React moves the field instead of its text. */
export interface IngredientRow {
  key: string;
  amount: string;
  unit: Unit;
  name: string;
}

export interface StepRow {
  key: string;
  text: string;
}

/** What is in the fields, valid or not. */
export interface Form {
  title: string;
  origin: string;
  minutes: string;
  portions: number;
  tags: string[];
  ingredients: IngredientRow[];
  steps: StepRow[];
}

export const newKey = () => crypto.randomUUID();
export const newIngredient = (): IngredientRow => ({ key: newKey(), amount: '', unit: 'g', name: '' });
export const newStep = (): StepRow => ({ key: newKey(), text: '' });

export const emptyForm = (): Form => ({
  title: '',
  origin: '',
  minutes: '',
  portions: 4,
  tags: [],
  ingredients: [newIngredient()],
  steps: [newStep()],
});

export const toForm = (recipe: RecipeContent): Form => ({
  title: recipe.title,
  origin: recipe.origin,
  minutes: recipe.minutes === null ? '' : String(recipe.minutes),
  portions: recipe.basePortions,
  tags: recipe.tags,
  ingredients: recipe.ingredients.map(({ amount, unit, name }) => ({ key: newKey(), amount: amountText(amount), unit, name })),
  steps: recipe.steps.map(({ text }) => ({ key: newKey(), text })),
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
    origin: form.origin,
    minutes: minutes ? Number(minutes) : null,
    basePortions: form.portions,
    tags: form.tags,
    ingredients,
    steps: form.steps,
  });
}

export function sameForm(a: Form, b: Form): boolean {
  // An untouched row is not worth asking about.
  const comparable = ({ ingredients, steps, ...rest }: Form) =>
    JSON.stringify([
      [rest.title, rest.origin, rest.minutes, rest.portions, rest.tags],
      ingredients.filter(({ amount, name }) => amount || name).map(({ amount, unit, name }) => [amount, unit, name]),
      steps.filter(({ text }) => text).map(({ text }) => text),
    ]);
  return comparable(a) === comparable(b);
}
