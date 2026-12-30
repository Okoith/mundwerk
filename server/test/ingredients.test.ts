import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { findSuggestions, prepareSuggestions } from '../../client/src/editor/suggestions.ts';
import { parseIngredients } from '../../shared/ingredient-list.ts';

const known = prepareSuggestions(parseIngredients(readFileSync(new URL('../../daten/zutaten.csv', import.meta.url), 'utf8')));
const names = (typed: string) => findSuggestions(known, typed).map(({ name }) => name);

test('suggests ingredients, the frequent ones first', () => {
  assert.equal(known.length, 1000);
  assert.equal(names('zw')[0], 'Zwiebel');
  assert.equal(names('ZWIEB')[0], 'Zwiebel');
  assert.ok(names('ol').includes('Olivenöl'));
  assert.ok(names('oliven oel').includes('Olivenöl'), 'spelled differently');
  assert.ok(names('zw').length <= 5);
});

test('finds synonyms and says which one it was', () => {
  assert.deepEqual(findSuggestions(known, 'Porree'), [{ name: 'Lauch', synonym: 'Porree' }]);
});

test('is quiet when there is nothing to help with', () => {
  for (const typed of ['', 'z', ' ', '%%', 'Zwiebel', 'zwiebeln ', 'Mondstaub', '🍲🍲']) assert.deepEqual(names(typed), [], typed);
});
