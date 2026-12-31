import { type Duration, findDurations } from './durations.ts';
import type { KnownIngredient } from './ingredient-list.ts';
import type { StepIngredient } from './recipe.ts';

/** What belongs to one step, besides its text. */
export interface StepDetails {
  ingredients: {
    /** Position in the ingredients of the recipe. */
    index: number;
    /** False if it is also needed elsewhere, then nobody knows how much of it belongs here. */
    showAmount: boolean;
    /** Part of the amount that belongs here. */
    share: number;
  }[];
  durations: Duration[];
}

/*
 * Recognises ingredients by comparing words, nothing else. Whole words only: "Lauch" is
 * not in "Schnittlauch". When in doubt nothing is found, a missing hint does less harm
 * than a wrong one.
 *
 * What Claude or a person said about a step comes first, see "describeSteps".
 */

interface Token {
  /** Lower case, without hyphens. */
  word: string;
  isUpper: boolean;
  start: number;
  end: number;
}

// "Zwiebel-" in "Zwiebel- und Lauchringe" is only a part of a word and stays one here.
const TOKEN = /[\p{L}\p{M}\d]+(?:['’-][\p{L}\p{M}\d]+)*-?/gu;

const tokenize = (text: string): Token[] =>
  [...text.normalize('NFC').matchAll(TOKEN)].map(([word], position, all) => ({
    word: word.toLowerCase().replace(/ß/g, 'ss').replace(/(?!^)['’-](?=.)/g, ''),
    isUpper: /^\p{Lu}/u.test(word),
    start: all[position]!.index,
    end: all[position]!.index + word.length,
  }));

/** "roten Zwiebeln" and "rote Zwiebeln" are the same, only the end of adjectives differs. */
const stem = (word: string) => word.replace(/(?<=...)e[nmrs]?$/, '');

const phraseKey = (words: string[]) => [...words.slice(0, -1).map(stem), words.at(-1)].join(' ');
const wordsOf = (text: string) => tokenize(text).map(({ word }) => word);

// Would look like the inflected form of an ingredient.
const VERBS = new Set(['pfeffern', 'buttern', 'zuckern', 'ölen', 'eis']);

/** "Zwiebeln", "des Mehls", "Karotten". What the list does not say, because it only has the basic forms. */
function inflect(word: string): string[] {
  const forms = [];
  if (/(e|el|er)$/.test(word)) forms.push(`${word}n`);
  if (word.length >= 4 && !/(s|x|z|n)$/.test(word)) forms.push(`${word}s`);
  return forms.filter((form) => !VERBS.has(form));
}

interface Phrase {
  key: string;
  /** Made up by "inflect", so it only counts as a noun: "Pfeffern" is one, "pfeffern" is not. */
  isInflected: boolean;
}

function phrasesOf(text: string): Phrase[] {
  const words = wordsOf(text);
  if (words.length === 0) return [];
  const last = words.at(-1)!;
  return [
    { key: phraseKey(words), isInflected: false },
    ...inflect(last).map((form) => ({ key: phraseKey([...words.slice(0, -1), form]), isInflected: true })),
  ];
}

/** The list, prepared for comparing. Create it once, it is worth keeping. */
export interface Vocabulary {
  /** Which entries a phrase can mean. */
  entries: Map<string, Set<number>>;
  list: KnownIngredient[];
  longest: number;
}

export function createVocabulary(list: KnownIngredient[]): Vocabulary {
  const entries = new Map<string, Set<number>>();
  const add = (key: string, index: number) => entries.set(key, (entries.get(key) ?? new Set()).add(index));
  const forms = list.map(({ name, plural, synonyms }) => [name, plural, ...synonyms].flatMap(phrasesOf));
  forms.forEach((phrases, index) => phrases.forEach(({ key, isInflected }) => !isInflected && add(key, index)));
  // What someone wrote down as a name is never the inflected form of something else.
  const names = new Set(entries.keys());
  forms.forEach((phrases, index) => phrases.forEach(({ key, isInflected }) => isInflected && !names.has(key) && add(key, index)));
  const longest = Math.max(1, ...[...entries.keys()].map((key) => key.split(' ').length));
  return { entries, list, longest };
}

/** How sure it is that a phrase means an ingredient of the recipe. */
type Claim = {
  index: number;
  /** The same for two lines with the same ingredient. */
  identity: string;
  /** "own" is what the recipe says, "head" only "Zwiebeln" of "Rote Zwiebeln". */
  kind: 'own' | 'synonym' | 'head';
  isInflected: boolean;
};

// "Tomaten in Öl", "Mehl Type 405", "Eier Größe M": what follows only describes it.
const DESCRIPTION = /\s(?:in|im|aus|mit|ohne|für|zum|zur|von|vom|nach|ca|type|typ|größe|gr|à|a|z)(?![\p{L}]).*$|\s\d.*$/isu;
const SEPARATOR = /\s*(?:[,;/&+]|\s(?:und|oder|bzw\.?)\s)\s*/iu;

/** What a line of the ingredients means, without all that describes it. */
function readName(name: string, { entries, longest }: Vocabulary): { own: string; entry?: number }[] {
  const clean = name.normalize('NFC').replace(/\([^)]*\)?/g, ' ').trim();
  const whole = entries.get(phraseKey(wordsOf(clean)));
  if (whole?.size === 1) return [{ own: clean, entry: [...whole][0] }];
  return clean.split(SEPARATOR).flatMap((part, position) => {
    const text = ` ${part}`.replace(DESCRIPTION, '').trim();
    const tokens = tokenize(text);
    if (tokens.length === 0) return [];
    // In German the noun that counts is the last one: "Curry Paste" is no curry. In lower
    // case only "gehackt" and the like can follow.
    const isLower = tokens.every(({ isUpper }) => !isUpper);
    const end = isLower ? tokens.length : tokens.findLastIndex(({ isUpper }) => isUpper) + 1;
    for (let stop = tokens.length; stop >= (isLower ? 1 : end); stop -= 1) {
      for (let start = Math.max(0, stop - longest); start < stop; start += 1) {
        const words = tokens.slice(start, stop);
        const found = entries.get(phraseKey(words.map(({ word }) => word))) ?? entries.get(words.map(({ word }) => word).join(''));
        if (found?.size === 1) return [{ own: text.slice(words[0]!.start, words.at(-1)!.end), entry: [...found][0] }];
      }
    }
    // Unknown is fine as well, but then it has to be the ingredient itself.
    return position === 0 ? [{ own: text.slice(0, tokens[end - 1]!.end) }] : [];
  });
}

/** The entry that a line of a shopping list is about, however it is described. The first one of several. */
export function recognise(name: string, vocabulary: Vocabulary): { entry: KnownIngredient; isOnlyOne: boolean } | undefined {
  const parts = readName(name, vocabulary);
  const found = parts.find(({ entry }) => entry !== undefined);
  return found && { entry: vocabulary.list[found.entry!]!, isOnlyOne: parts.length === 1 };
}

function claimsOf(ingredients: { name: string }[], vocabulary: Vocabulary): Map<string, Claim[]> {
  const claims = new Map<string, Claim[]>();
  const names = ingredients.map(({ name }) => readName(name, vocabulary));
  names.forEach((parts, index) => {
    for (const { own, entry } of parts) {
      const ownKey = phraseKey(wordsOf(own));
      const identity = entry === undefined ? `text ${ownKey}` : `entry ${entry}`;
      const add = (text: string, kind: Claim['kind']) => {
        for (const { key, isInflected } of phrasesOf(text)) {
          // "Eis" is no form of "Ei", whoever the list knows by that name.
          const meant = vocabulary.entries.get(key);
          if (kind !== 'head' && entry !== undefined && meant && !meant.has(entry)) continue;
          if (kind !== 'head' && entry === undefined && meant) continue;
          const others = claims.get(key) ?? [];
          if (!others.some((claim) => claim.index === index)) claims.set(key, [...others, { index, identity, kind, isInflected }]);
        }
      };
      add(own, 'own');
      if (entry === undefined) {
        const last = wordsOf(own).at(-1)!;
        // "Mondkartoffeln", and the text says "eine Mondkartoffel".
        if (/(el|er|e)n$/.test(last)) add(own.trim().slice(0, -1), 'own');
      } else {
        const { name, plural, synonyms } = vocabulary.list[entry]!;
        const isName = [name, plural].some((form) => form && phrasesOf(form).some(({ key }) => key === ownKey));
        for (const form of [name, plural]) if (form) add(form, isName ? 'own' : 'synonym');
        for (const form of synonyms) add(form, 'synonym');
        // "Rote Linsen", and the text only says "Linsen".
        for (const form of isName ? [own, name, plural] : [own]) {
          const words = tokenize(form);
          const isDescribed = words.length > 1 && words.slice(0, -1).every(({ word }) => /(e|er|es|en)$/.test(word)) && words.at(-1)!.isUpper;
          if (isDescribed) add(form.slice(words.at(-1)!.start), 'head');
        }
      }
    }
  });
  return claims;
}

const NOT = new Set(['ohne', 'kein', 'keine', 'keinen', 'keinem', 'keiner', 'statt', 'anstatt', 'anstelle']);
const LINKS = /^\s*(?:,|und|oder|\/|&)\s*$/i;

/** What a text names, in the order of the text. */
function findIngredients(text: string, claims: Map<string, Claim[]>, vocabulary: Vocabulary, longest: number): { key: string; claims: Claim[] }[] {
  const found: { key: string; claims: Claim[] }[] = [];
  const normal = text.normalize('NFC');
  const tokens = tokenize(normal);
  let negatedUntil = -1;
  for (let position = 0; position < tokens.length; ) {
    let length = 0;
    let key = '';
    // The longest one counts, "saure Sahne" is no "Sahne" even if the recipe has only that.
    for (let size = Math.min(longest, tokens.length - position); size > 0 && !length; size -= 1) {
      const part = tokens.slice(position, position + size);
      if (part.some((token, index) => index > 0 && !/^\s+$/.test(normal.slice(part[index - 1]!.end, token.start)))) continue;
      key = phraseKey(part.map(({ word }) => word));
      if (claims.has(key) || vocabulary.entries.has(key)) length = size;
    }
    const before = tokens[position - 1];
    if (length === 0) {
      position += 1;
      continue;
    }
    const last = tokens[position + length - 1]!;
    // "ohne Salz und Pfeffer" is about both.
    const continues = before && negatedUntil === position - 1 && LINKS.test(normal.slice(before.end, tokens[position]!.start));
    const linked = tokens[position - 2] && negatedUntil === position - 2 && LINKS.test(normal.slice(tokens[position - 2]!.end, tokens[position]!.start));
    const isNegated = (before && NOT.has(before.word)) || continues || linked;
    if (isNegated) negatedUntil = position + length - 1;
    // "das Curry" is the dish, the spice is "der Curry" or has no article.
    const isDish = last.word === 'curry' && before && ['das', 'dem', 'ins', 'im', 'zum'].includes(before.word);
    const candidates = (claims.get(key) ?? []).filter(({ isInflected }) => !isInflected || last.isUpper);
    if (!isNegated && !isDish && candidates.length > 0) found.push({ key, claims: candidates });
    position += length;
  }
  return found;
}

/** Finds out what belongs to which step. Without the vocabulary only the times are certain enough. */
export function readSteps(ingredients: { name: string }[], steps: { text: string }[], vocabulary?: Vocabulary): StepDetails[] {
  const durations = steps.map(({ text }) => findDurations(text));
  if (!vocabulary) return durations.map((times) => ({ ingredients: [], durations: times }));

  const claims = claimsOf(ingredients, vocabulary);
  const longest = Math.max(vocabulary.longest, ...[...claims.keys()].map((key) => key.split(' ').length));
  const ownWords = [...claims.values()].flat().filter(({ kind }) => kind === 'own');
  const lastWords = new Map(ownWords.map(({ identity }) => [identity, [] as string[]]));
  for (const [key, list] of claims) {
    for (const { kind, identity } of list) if (kind === 'own') lastWords.get(identity)!.push(key.split(' ').at(-1)!);
  }

  const identify = (list: Claim[], key: string): Claim | undefined => {
    const identities = new Set(list.map(({ identity }) => identity));
    // "Zwiebeln" with yellow and red ones in the recipe, or "Brühe" with two kinds of it.
    if (identities.size !== 1) return undefined;
    const [claim] = list as [Claim];
    if (claim.kind === 'synonym') {
      for (const [identity, words] of lastWords) {
        if (identity !== claim.identity && words.some((word) => word.endsWith(key))) return undefined;
      }
    }
    return claim;
  };

  /** Lines that an unclear word may have meant. Then their amount is unclear as well. */
  const unclear = new Set<number>();
  const perStep = steps.map(({ text }) => {
    const identities = new Map<string, number>();
    for (const match of findIngredients(text, claims, vocabulary, longest)) {
      const claim = identify(match.claims, match.key);
      if (!claim) for (const { index } of match.claims) unclear.add(index);
      if (claim && !identities.has(claim.identity)) identities.set(claim.identity, claim.index);
    }
    return identities;
  });

  const lines = new Map<string, Set<number>>();
  for (const { identity, index } of ownWords) lines.set(identity, (lines.get(identity) ?? new Set()).add(index));
  return perStep.map((identities, step) => {
    const seen = new Set<number>();
    const list: StepDetails['ingredients'] = [];
    for (const [identity, index] of identities) {
      // "Salz und Pfeffer" in one line is one ingredient with two names.
      if (seen.has(index)) continue;
      seen.add(index);
      const elsewhere = perStep.some((other, position) => position !== step && [...other.values()].includes(index));
      list.push({ index, showAmount: !elsewhere && !unclear.has(index) && lines.get(identity)!.size === 1, share: 1 });
    }
    return { ingredients: list, durations: durations[step]! };
  });
}

/** What belongs to which step: as it was said, otherwise as the text lets one assume. */
export function describeSteps(
  ingredients: { name: string }[],
  steps: { text: string; ingredients: StepIngredient[] }[],
  vocabulary?: Vocabulary,
): StepDetails[] {
  const said = new Set(steps.flatMap((step) => step.ingredients.map(({ index }) => index)));
  return readSteps(ingredients, steps, vocabulary).map((read, position) => {
    const own = steps[position]!.ingredients;
    return {
      durations: read.durations,
      ingredients:
        own.length > 0
          ? own.map(({ index, share }) => ({ index, showAmount: share !== null, share: share ?? 1 }))
          : // A part of it belongs elsewhere, so nobody knows how much is left for this step.
            read.ingredients.map((entry) => ({ ...entry, showAmount: entry.showAmount && !said.has(entry.index) })),
    };
  });
}
