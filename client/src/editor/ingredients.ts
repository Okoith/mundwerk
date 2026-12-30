import { type Known, type Suggestion, findSuggestions, parseIngredients } from './suggestions.ts';

let known: Promise<Known[]> | undefined;

/** Loaded with the first ingredient someone types, nobody else needs it. */
async function load(): Promise<Known[]> {
  const { default: csv } = await import('../../../daten/zutaten.csv?raw');
  return parseIngredients(csv);
}

/** Without a network there are simply no suggestions, typing always works. */
export async function suggestIngredients(typed: string): Promise<Suggestion[]> {
  try {
    known ??= load();
    return findSuggestions(await known, typed);
  } catch {
    known = undefined;
    return [];
  }
}
