import { searchTerms, searchText } from '../../../shared/search.ts';

export interface Suggestion {
  name: string;
  /** Why it is suggested, if the name itself does not show it. */
  synonym?: string;
}

export interface Known {
  name: string;
  /** The name first, then the plural and the synonyms. */
  words: { text: string; searched: string; isSynonym: boolean }[];
}

const MAX_SUGGESTIONS = 5;

/** The most frequent come first, as in the file. */
export const parseIngredients = (csv: string): Known[] =>
  csv
    .split(/\r?\n/)
    .slice(1)
    .filter(Boolean)
    .map((line) => {
      const [name = '', plural = '', synonyms = ''] = line.split(';');
      const word = (isSynonym: boolean) => (text: string) => ({ text, searched: ` ${searchText(text)}`, isSynonym });
      return { name, words: [...[name, plural].filter(Boolean).map(word(false)), ...synonyms.split('|').filter(Boolean).map(word(true))] };
    });

const lower = (text: string) => text.trim().toLocaleLowerCase('de');

export function findSuggestions(ingredients: Known[], typed: string): Suggestion[] {
  const query = lower(typed);
  if ([...query].length < 2) return [];
  // Whoever has written out a name needs no help any more.
  if (ingredients.some(({ words }) => words.some(({ text, isSynonym }) => !isSynonym && lower(text) === query))) return [];
  const terms = searchTerms(typed);
  if (terms.length === 0) return [];
  // The first word counts from the beginning of the name, then of any word, then anywhere.
  const rank = (searched: string) => {
    const [first, ...rest] = terms.map((spellings) =>
      Math.min(
        ...spellings.map((word) =>
          searched.startsWith(` ${word}`) ? 0 : searched.includes(` ${word}`) ? 1 : word.length > 2 && searched.includes(word) ? 2 : 3,
        ),
      ),
    ) as [number, ...number[]];
    return rest.includes(3) ? 3 : first;
  };
  return ingredients
    .map(({ name, words }) => {
      const ranked = words.map((word) => ({ ...word, rank: rank(word.searched) }));
      const best = ranked.reduce((a, b) => (b.rank < a.rank ? b : a));
      return { name, synonym: best.isSynonym ? best.text : undefined, rank: best.rank };
    })
    .filter((entry) => entry.rank < 3)
    .sort((a, b) => a.rank - b.rank)
    .slice(0, MAX_SUGGESTIONS)
    .map(({ name, synonym }) => ({ name, synonym }));
}
