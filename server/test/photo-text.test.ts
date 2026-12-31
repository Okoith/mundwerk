import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Question } from '../../shared/draft.ts';
import { StageError } from '../src/errors.ts';
import { MAX_EDGE, MAX_IMAGE_TOKENS, imageTokens, readableSize } from '../src/photo-limits.ts';
import { PHOTO_SCHEMA, PHOTO_TEXT_SCHEMA } from '../src/recipe-prompts.ts';
import { readPhotoText, readPhotos } from '../src/recipe-writer.ts';
import { PAGE, pageRecipe } from './claude-helpers.ts';

const open = (questions: Question[]) => questions.flatMap((question) => (question.kind === 'open' ? [question.text] : []));
const read = (changes: object = {}, page = PAGE) => {
  const { result } = readPhotos(pageRecipe({ pages: [page], ...changes }));
  assert.ok(result);
  return result;
};
const one = (line: string, amount: number | null, unit: string, quote = line) => {
  const { recipe, questions } = read({ ingredients: [{ name: 'Zutat', amount, unit, quote }], steps: [{ text: 'Rühren.', quote: 'Rühren.', ingredients: [] }] }, `Mondfladen\n${line}\nRühren.`);
  return { amount: recipe.ingredients[0]!.amount, questions };
};

test('what is written on a photo becomes a recipe, and doubts become questions', () => {
  const { recipe, quotes, questions } = read();
  assert.deepEqual(
    recipe.ingredients.map(({ name, amount, unit }) => [name, amount, unit]),
    [
      ['Mondmehl', 250, 'g'],
      ['Sternensalz', 0.5, 'TL'],
      ['Buttermilch', null, 'g'],
      ['Wasser', 240, 'ml'],
      ['Nebelzucker', null, 'g'],
      ['Öl', null, 'g'],
    ],
  );
  assert.equal(quotes[1], 'Bei 180 °C 20-25 Min. backen.');
  assert.deepEqual(questions.map(({ kind }) => kind), ['open', 'open', 'open']);
  const [cups, sugar, gap] = open(questions);
  assert.match(cups!, /„Buttermilch“.*„2 cups Buttermilch“/);
  assert.match(sugar!, /„Nebelzucker“.*„2\[unleserlich\] g Nebelzucker“/);
  assert.match(gap!, /nicht zu lesen.*\[unleserlich\] servieren/);
});

test('foreign measures are never converted, the wording is asked about', () => {
  for (const [line, amount, unit] of [
    ['2 cups Mehl', 2, 'Stück'],
    ['1 ½ Tassen Mehl', 1.5, 'Packung'],
    ['eine Tasse Reis', 1, 'Stück'],
    ['8 oz Schokolade', 8, 'g'],
    ['4 fl. oz Sahne', 120, 'ml'],
    ['1 lb Hack', 1, 'kg'],
    ['1 Becher Sahne', 200, 'g'],
  ] as const) {
    const { amount: found, questions } = one(line, amount, unit);
    assert.equal(found, null, line);
    assert.equal(open(questions).filter((text) => text.includes(`„${line}“`)).length, 1, line);
  }
  assert.equal(one('120 g Butter (½ cup)', 120, 'g').amount, 120);
  assert.equal(one('1 Dose Kokosmilch', 1, 'Dose').amount, 1);
  assert.equal(one('1 Pfund Mehl', 500, 'g').amount, 500);
});

test('an amount beside a gap is not taken over, wherever the quote ends', () => {
  assert.equal(one('[unleserlich]50 g Mehl', 50, 'g', '50 g Mehl').amount, null);
  assert.equal(one('50 g Mehl', 50, 'g').amount, 50);
  // Not on the photo at all. That is simply missing.
  const { amount, questions } = one('Mehl', 500, 'g', '500 g Mehl');
  assert.deepEqual([amount, questions.map(({ kind }) => kind)], [null, ['portions', 'amounts']]);
});

test('of two numbers the smaller one is entered, and someone is asked', () => {
  for (const [line, amount, unit] of [['2-3 Zehen Knoblauch', 2, 'Zehe'], ['200 bis 250 g Mehl', 200, 'g']] as const) {
    const { amount: found, questions } = one(line, amount, unit);
    assert.equal(found, amount);
    assert.equal(open(questions).filter((text) => text.includes(`„${line}“`) && text.includes('kleinere')).length, 1, line);
  }
});

test('a step that changes a time or a temperature is pointed out', () => {
  const steps = (text: string) => open(read({ steps: [{ text, quote: 'Bei 180 °C 20-25 Min. backen.', ingredients: [] }] }).questions).filter((question) => question.includes('Schritt'));
  assert.deepEqual(steps('Bei 180 Grad etwa 20 bis 25 Minuten backen.'), []);
  assert.equal(steps('Bei 200 °C 20 bis 25 Minuten backen.').length, 2);
  const [lost] = steps('Bei 180 °C backen.');
  assert.match(lost!, /„20-25 Min\.?“, in Schritt 1 fehlt das/);
  const [added] = steps('Bei 180 °C 20 bis 25 Minuten backen, dann 45 Minuten warten.');
  assert.match(added!, /„45“/);
});

test('several recipes are asked about, none is said plainly', () => {
  const several = readPhotos({ pages: ['Mondfladen', 'Sternsuppe'], recipes: ['Mondfladen', ' Sternsuppe ', 'Mondfladen', ''] });
  assert.deepEqual(several, { transcript: 'Mondfladen\n\nSternsuppe', choices: ['Mondfladen', 'Sternsuppe'], result: null });
  for (const data of [null, {}, { pages: ['Ein Brief'], recipes: [] }, { pages: [], recipes: ['Suppe'] }, pageRecipe({ ingredients: [], steps: [] })]) {
    assert.throws(() => readPhotos(data), (error) => error instanceof StageError && error.code === 'tidy_no_recipe');
  }
  assert.equal(readPhotoText(pageRecipe(), PAGE).recipe.title, 'Mondfladen');
});

test('the schemas are what the API accepts, with the transcript first', () => {
  assert.deepEqual(Object.keys(PHOTO_SCHEMA.properties).slice(0, 2), ['pages', 'recipes']);
  for (const schema of [PHOTO_SCHEMA, PHOTO_TEXT_SCHEMA]) assert.deepEqual(schema.required, Object.keys(schema.properties));
});

test('a photo is as large as it can be read, and never larger', () => {
  for (const [width, height] of [[4032, 3024], [3024, 4032], [8000, 8000], [9000, 600], [2576, 2576], [3000, 1]] as const) {
    const size = readableSize(width, height);
    assert.ok(Math.max(size.width, size.height) <= MAX_EDGE && imageTokens(size.width, size.height) <= MAX_IMAGE_TOKENS, `${width} x ${height}`);
    assert.ok(size.width / width > 0.2 && size.height >= 1);
    if (height > 100) assert.ok(Math.abs(size.width / size.height / (width / height) - 1) < 0.01);
  }
  assert.deepEqual(readableSize(1170, 2532), { width: 1170, height: 2532 });
  assert.ok(imageTokens(readableSize(4032, 3024).width, readableSize(4032, 3024).height) > 0.97 * MAX_IMAGE_TOKENS);
});
