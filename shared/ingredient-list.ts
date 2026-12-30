/** One line of daten/zutaten.csv. */
export interface KnownIngredient {
  name: string;
  /** Empty if it is not counted or stays the same. */
  plural: string;
  synonyms: string[];
}

/** The most frequent come first, as in the file. */
export const parseIngredients = (csv: string): KnownIngredient[] =>
  csv
    .split(/\r?\n/)
    .slice(1)
    .filter(Boolean)
    .map((line) => {
      const [name = '', plural = '', synonyms = ''] = line.split(';');
      return { name, plural, synonyms: synonyms.split('|').filter(Boolean) };
    });
