// Makes the shopping list out of recipes, own entries and ticks. Runs on the phone, so that
// it works without a network, and on the server, which throws away ticks of lines that are gone.
import { type Amount, type Need, type Unit, UNITS, sum, toBase } from './amounts.ts';
import type { KnownIngredient } from './ingredient-list.ts';
import { type Ingredient, type RecipeSummary, textKey } from './recipe.ts';
import { type Vocabulary, createVocabulary, recognise } from './step-details.ts';

export const SHOPPING_LIMITS = { itemLength: 80, items: 200, recipes: 50, changes: 100, key: 260, members: 5 };

export type ShoppingRecipe = Pick<RecipeSummary, 'id' | 'title' | 'coverImageId' | 'illustrationId' | 'isPainting'> & {
  portions: number;
  basePortions: number;
  ingredients: Ingredient[];
};

export interface ShoppingItem {
  /** Made on the phone. */
  id: string;
  text: string;
}

/** What was bought of a line, in the stored form: one amount for each unit. */
export type Bought = Partial<Record<Unit, number>>;

/** Everyone else, by name. Nobody is told the ids of a list. */
export interface Sharing {
  members: string[];
  /** Who has been asked to join and has not answered yet. */
  invited: { id: string; name: string }[];
  /** Asked by others. All that is said before joining is who is there already. */
  invitations: { id: string; from: string; members: string[] }[];
}

/** Someone who can be asked to join. */
export interface Person {
  id: string;
  name: string;
}

export interface ShoppingState {
  recipes: ShoppingRecipe[];
  /** In the order they were written down. */
  items: ShoppingItem[];
  ticks: Record<string, Bought>;
  /** Who it was, if it was somebody else. A phone may still hold a state from before there was sharing. */
  tickedBy?: Record<string, string>;
  sharing?: Sharing;
  /** Says whether anything is different from last time. */
  version?: string;
}

/** What also works without a network. The id lets the server recognise what it knows already. */
export type ShoppingChange = { id: string } & (
  | { type: 'tick'; key: string; amounts: Bought }
  | { type: 'untick'; key: string }
  | { type: 'add'; item: ShoppingItem }
  | { type: 'remove'; itemId: string }
);

export interface ShoppingLine {
  key: string;
  name: string;
  /** Empty means "etwas". Not there for own entries, whose text says it all. */
  amounts?: Amount[];
  itemId?: string;
  department: string;
  isDone: boolean;
  /** Only if it is done and was somebody else. */
  doneBy?: string;
}

export const OTHER = 'Sonstiges';
/** The way through a usual supermarket. */
export const DEPARTMENTS = [
  'Obst',
  'Gemüse',
  'Salat und Kräuter',
  'Brot und Backwaren',
  'Fleisch und Geflügel',
  'Wurst und Schinken',
  'Fisch und Meeresfrüchte',
  'Milch, Eier und Käse',
  'Vegan und vegetarisch',
  'Nudeln, Reis und Getreide',
  'Hülsenfrüchte, Nüsse und Samen',
  'Konserven und Eingelegtes',
  'Gewürze',
  'Essig, Öl und Soßen',
  'Backen und Süßes',
  'Getränke',
  OTHER,
];

/** The list of ingredients, prepared once. */
export interface Shop {
  vocabulary: Vocabulary;
  /** Which entry a name means. Whole names only, nothing that is merely similar. */
  names: Map<string, KnownIngredient>;
}

export function createShop(list: KnownIngredient[]): Shop {
  const names = new Map<string, KnownIngredient>();
  const unclear = new Set<string>();
  for (const entry of list) for (const name of [entry.name, entry.plural]) if (name && !names.has(textKey(name))) names.set(textKey(name), entry);
  const synonyms = new Map<string, KnownIngredient>();
  for (const entry of list) {
    for (const synonym of entry.synonyms.map(textKey)) {
      if (synonyms.has(synonym) && synonyms.get(synonym) !== entry) unclear.add(synonym);
      synonyms.set(synonym, entry);
    }
  }
  // What is the name of one thing is not the other word for another.
  for (const [synonym, entry] of synonyms) if (!names.has(synonym) && !unclear.has(synonym)) names.set(synonym, entry);
  return { vocabulary: createVocabulary(list), names };
}

/** "2 l " of "2 l Milch", "3 " of "3 Bananen". */
export const leadingAmount = (text: string): string =>
  new RegExp(String.raw`^\s*\d[\d.,/⁄½¼¾\s-]*(?:(?:${[...UNITS, 'Prisen', 'Zehen', 'Scheiben', 'Dosen', 'Packungen', 'Pck', 'Pkg', 'St', 'Kiste', 'Kisten', 'Flasche', 'Flaschen', 'Becher', 'Glas', 'Gläser', 'x'].join('|')})\.?\s+)?|^\s*[½¼¾]\s*`, 'i').exec(text)?.[0] ?? '';

export const itemKey = (id: string) => `eigen:${id}`;

/** "Anna, Ben und Cleo". */
export const nameList = (names: string[]): string => new Intl.ListFormat('de', { type: 'conjunction' }).format(names);

/** All lines in the order of the shop, the ticked ones included. */
export function makeList({ recipes, items, ticks, tickedBy = {} }: ShoppingState, shop: Shop): ShoppingLine[] {
  const lines = new Map<string, { names: string[]; entry: KnownIngredient | undefined; department: string; needs: Need[] }>();
  for (const { ingredients, portions, basePortions } of recipes) {
    for (const { name, ...entered } of ingredients) {
      const entry = shop.names.get(textKey(name));
      const about = entry ? { entry, isOnlyOne: true } : recognise(name, shop.vocabulary);
      // Comes out of the tap, "lauwarmes Wasser" too.
      if (about?.isOnlyOne && about.entry.name === 'Wasser') continue;
      const key = `zutat:${textKey(entry?.name ?? name)}`;
      const line = lines.get(key) ?? { names: [], entry, department: about?.entry.department ?? OTHER, needs: [] };
      if (!line.names.some((other) => textKey(other) === textKey(name))) line.names.push(name);
      line.needs.push({ entered, portions, basePortions });
      lines.set(key, line);
    }
  }
  const all: ShoppingLine[] = [...lines].map(([key, { names, entry, department, needs }]) => {
    const amounts = sum(needs);
    // Written in the same way everywhere, it stays that way.
    const name = names.length === 1 ? names[0]! : entry!.plural || entry!.name;
    return { key, name, amounts, department, isDone: isEnough(ticks[key], amounts) };
  });
  for (const { id, text } of items) {
    const key = itemKey(id);
    const department = recognise(text.slice(leadingAmount(text).length), shop.vocabulary)?.entry.department ?? OTHER;
    all.push({ key, name: text, itemId: id, department, isDone: ticks[key] !== undefined });
  }
  const place = ({ department }: ShoppingLine) => DEPARTMENTS.indexOf(department);
  return all.map((line) => ({
    ...line,
    ...(place(line) < 0 ? { department: OTHER } : {}),
    ...(line.isDone && Object.hasOwn(tickedBy, line.key) ? { doneBy: tickedBy[line.key]! } : {}),
  })).sort((a, b) => place(a) - place(b));
}

/** What a tick keeps, so that the line opens again as soon as more is needed. */
export const boughtOf = (amounts: Amount[] = []): Bought => Object.fromEntries(amounts.map(toBase).map(({ amount, unit }) => [unit, amount!]));

const isEnough = (bought: Bought | undefined, needed: Amount[]): boolean =>
  bought !== undefined && needed.map(toBase).every(({ amount, unit }) => (Object.hasOwn(bought, unit) ? bought[unit]! : -1) >= amount!);

/** The state as it will be once the server knows about the changes. */
export function applyChanges(state: ShoppingState, changes: ShoppingChange[]): ShoppingState {
  let { items } = state;
  const [ticks, tickedBy] = [{ ...state.ticks }, { ...state.tickedBy }];
  for (const change of changes) {
    // From now on it was this person, or nobody.
    if (change.type === 'tick' || change.type === 'untick') delete tickedBy[change.key];
    if (change.type === 'tick') ticks[change.key] = change.amounts;
    else if (change.type === 'untick') delete ticks[change.key];
    else if (change.type === 'add') items = items.some(({ id }) => id === change.item.id) ? items : [...items, change.item];
    else {
      items = items.filter(({ id }) => id !== change.itemId);
      delete ticks[itemKey(change.itemId)];
    }
  }
  return { ...state, items, ticks, tickedBy };
}
