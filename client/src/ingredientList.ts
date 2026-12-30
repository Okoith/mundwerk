import { type KnownIngredient, parseIngredients } from '../../shared/ingredient-list.ts';

let loading: Promise<KnownIngredient[]> | undefined;

/** Not part of the start of the app, only the editor and the recipes need it. */
export function loadIngredientList(): Promise<KnownIngredient[]> {
  loading ??= import('../../daten/zutaten.csv?raw').then(({ default: csv }) => parseIngredients(csv));
  // The next one who needs it tries again.
  loading.catch(() => (loading = undefined));
  return loading;
}
