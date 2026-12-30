import { loadIngredientList } from '../ingredientList.ts';
import { type Known, type Suggestion, findSuggestions, prepareSuggestions } from './suggestions.ts';

let known: Known[] | undefined;

/** Without a network there are simply no suggestions, typing always works. */
export async function suggestIngredients(typed: string): Promise<Suggestion[]> {
  try {
    known ??= prepareSuggestions(await loadIngredientList());
    return findSuggestions(known, typed);
  } catch {
    return [];
  }
}
