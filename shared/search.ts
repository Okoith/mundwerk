const MAX_LENGTH = 100;
const MAX_TERMS = 8;

const clean = (text: string) =>
  text
    .replace(/ß/g, 'ss')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** The spellings "Käse", "Kase" and "Kaese" shall find each other: without dots, and with an e. */
function spellings(text: string): string[] {
  const lower = text.normalize('NFC').toLowerCase();
  const plain = clean(lower);
  const long = clean(lower.replace(/[äöü]/g, (letter) => ({ ä: 'ae', ö: 'oe', ü: 'ue' })[letter]!));
  return plain === long ? [plain] : [plain, long];
}

/** Text as it is searched: only lower case letters, digits and single spaces. */
export const searchText = (text: string): string => spellings(text).join(' ');

/** The words of a query, each in all of its spellings. */
export const searchTerms = (query: string): string[][] =>
  query
    .slice(0, MAX_LENGTH)
    .split(/[^\p{L}\p{N}\p{M}]+/u)
    .map((word) => spellings(word).filter(Boolean))
    .filter((term) => term.length > 0)
    .slice(0, MAX_TERMS);
