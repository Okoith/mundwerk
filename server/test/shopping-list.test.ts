// Every rule of SPEC.md, "Einkaufsliste", that can be worked out without a server.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Need, type Unit, formatAmounts, sum } from '../../shared/amounts.ts';
import { DEPARTMENTS, OTHER, type ShoppingRecipe, type ShoppingState, applyChanges, boughtOf, createShop, leadingAmount, makeList } from '../../shared/shopping.ts';
import { readIngredients } from '../src/config.ts';

const known = readIngredients();
const shop = createShop(known);

type Line = [amount: number | null, unit: Unit, name: string];
let count = 0;
const recipe = (lines: Line[], portions = 4, basePortions = 4): ShoppingRecipe => ({
  id: `r${(count += 1)}`,
  title: 'Mondsuppe',
  coverImageId: null,
  illustrationId: null,
  isPainting: false,
  portions,
  basePortions,
  ingredients: lines.map(([amount, unit, name]) => ({ amount, unit, name })),
});
const state = (recipes: ShoppingRecipe[], more: Partial<ShoppingState> = {}): ShoppingState => ({ recipes, items: [], ticks: {}, ...more });
const listOf = (...recipes: ShoppingRecipe[]) => makeList(state(recipes), shop);
const texts = (...recipes: ShoppingRecipe[]) => Object.fromEntries(listOf(...recipes).map(({ name, amounts }) => [name, formatAmounts(amounts!)]));
const need = (amount: number | null, unit: Unit, portions = 1, basePortions = 1): Need => ({ entered: { amount, unit }, portions, basePortions });
const total = (...needs: Need[]) => formatAmounts(sum(needs));

test('one line for each ingredient, the same by name, plural or synonym', () => {
  assert.deepEqual(texts(recipe([[2, 'Stück', 'Zwiebel']]), recipe([[1, 'Stück', 'zwiebeln']]), recipe([[1, 'Stück', ' Zwiebel ']])), { Zwiebeln: '4' });
  // Lauch and Porree, Knoblauch and Knobi.
  assert.deepEqual(texts(recipe([[1, 'Stück', 'Porree']]), recipe([[1, 'Stück', 'Lauch']])), { [known.find(({ name }) => name === 'Lauch')!.plural || 'Lauch']: '2' });
  assert.equal(listOf(recipe([[1, 'Zehe', 'Knobi'], [1, 'Zehe', 'Knoblauch']])).length, 1);
  // The own words stay while there is only one way of writing it.
  assert.deepEqual(Object.keys(texts(recipe([[1, 'Stück', 'Porree']]), recipe([[1, 'Stück', 'Porree']]))), ['Porree']);
});

test('what is only similar stays apart', () => {
  const names = ['Zwiebel', 'Rote Zwiebel', 'Zwiebeln, fein gewürfelt', 'Frühlingszwiebeln', 'Zwiebl', 'Mondstaub', 'Mondstaub, grob'];
  assert.equal(listOf(recipe(names.map((name): Line => [1, 'Stück', name]))).length, names.length);
  // Unknown ones are the same as well if they are written the same.
  assert.deepEqual(texts(recipe([[10, 'g', 'Mondstaub']]), recipe([[20, 'g', 'mondstaub']])), { Mondstaub: '30 g' });
});

test('a synonym of two things joins neither of them', () => {
  const two = createShop([
    { name: 'Mondkraut', plural: '', synonyms: ['Kraut'], department: 'Gemüse' },
    { name: 'Sternkraut', plural: '', synonyms: ['Kraut', 'Mondkraut'], department: 'Gemüse' },
  ]);
  assert.equal(two.names.has('kraut'), false);
  assert.equal(two.names.get('mondkraut')!.name, 'Mondkraut');
});

test('g with kg and ml with l are the same unit', () => {
  assert.equal(total(need(500, 'g'), need(1, 'kg')), '1,5 kg');
  assert.equal(total(need(250, 'ml'), need(0.5, 'l')), '750 ml');
  assert.equal(total(need(0.5, 'kg'), need(500, 'g')), '1 kg');
});

test('spoons never turn into anything else', () => {
  assert.equal(total(need(200, 'g'), need(2, 'EL')), '200 g + 2 EL');
  assert.equal(total(need(3, 'TL'), need(1, 'EL'), need(15, 'ml')), '15 ml + 1 EL + 3 TL');
  assert.equal(total(need(1, 'EL'), need(1.5, 'EL')), '2,5 EL');
  assert.equal(total(need(4, 'Stück'), need(200, 'g')), '200 g + 4 Stück');
  assert.equal(total(need(4, 'Stück')), '4');
});

test('"etwas" only if there is no amount at all', () => {
  assert.equal(total(need(null, 'g')), 'etwas');
  assert.equal(total(need(null, 'g'), need(null, 'EL')), 'etwas');
  assert.equal(total(need(null, 'g'), need(5, 'g')), '5 g');
});

test('adds up first and rounds then', () => {
  // Rounded one by one it would be 3 packs, 3 eggs and 15 g.
  assert.equal(total(...Array(3).fill(need(0.4, 'Packung'))), '2 Packungen');
  assert.equal(total(need(1, 'Stück', 1, 4), need(1, 'Stück', 1, 4), need(1, 'Stück', 1, 4)), '1');
  assert.equal(total(need(10, 'g', 1, 3), need(10, 'g', 1, 3), need(10, 'g', 1, 3)), '10 g');
  assert.equal(total(need(1, 'EL', 1, 3), need(1, 'EL', 1, 3)), '0,75 EL');
});

test('what is bought as a whole is rounded up', () => {
  const texts = (['Stück', 'Bund', 'Zehe', 'Scheibe', 'Dose', 'Packung'] as const).map((unit) => total(need(1, unit, 5, 4)));
  assert.deepEqual(texts, ['2', '2 Bund', '2 Zehen', '2 Scheiben', '2 Dosen', '2 Packungen']);
  assert.equal(total(need(0.5, 'Bund')), '1 Bund');
  // Also for the own portions, and an exact three is no four.
  assert.equal(total(need(1, 'Stück', 1, 3), need(1, 'Stück', 1, 3), need(1, 'Stück', 7, 3)), '3');
  assert.equal(total(need(0.1, 'Stück'), need(0.2, 'Stück'), need(0.7, 'Stück')), '1');
  assert.equal(total(need(1, 'Prise', 3, 2)), '1,5 Prisen');
});

test('the rest is rounded as in the recipe', () => {
  assert.equal(total(need(500, 'g', 5, 4)), '625 g');
  assert.equal(total(need(333, 'g', 5, 4)), '415 g');
  assert.equal(total(need(900, 'ml', 5, 4)), '1,125 l');
  // Nothing was converted, so it is what the recipe says.
  assert.equal(total(need(22, 'g', 4, 4)), '22 g');
  assert.equal(total(need(22, 'g', 4, 4), need(1, 'g', 4, 4)), '23 g');
  assert.equal(total(need(1, 'g', 1, 100)), '0,1 g');
});

test('counts with the chosen portions', () => {
  assert.deepEqual(texts(recipe([[600, 'g', 'Hokkaido-Kürbis'], [2, 'Stück', 'Ei']], 2, 4)), { 'Hokkaido-Kürbis': '300 g', Ei: '1' });
});

test('water comes out of the tap, mineral water does not', () => {
  const lines = listOf(recipe([[1, 'l', 'Wasser'], [100, 'ml', 'lauwarmes Wasser'], [1, 'EL', 'Wasser, kalt'], [1, 'l', 'Mineralwasser'], [1, 'Stück', 'Wassermelone'], [10, 'ml', 'Rosenwasser'], [100, 'ml', 'Wasser oder Brühe']]));
  assert.deepEqual(lines.map(({ name }) => name).sort(), ['Mineralwasser', 'Rosenwasser', 'Wasser oder Brühe', 'Wassermelone']);
  // Whoever writes it down wants to buy it.
  assert.equal(makeList(state([], { items: [{ id: 'a', text: 'Wasser' }] }), shop).length, 1);
});

test('every department of the list has its place, beginning with fruit and vegetables', () => {
  const used = new Set(known.map(({ department }) => department));
  assert.deepEqual([...used].filter((department) => !DEPARTMENTS.includes(department)), []);
  assert.deepEqual(DEPARTMENTS.filter((department) => !used.has(department)), [OTHER]);
  assert.deepEqual([DEPARTMENTS[0], DEPARTMENTS[1], DEPARTMENTS.at(-1)], ['Obst', 'Gemüse', OTHER]);
});

test('sorted by department, whatever else the line says', () => {
  const lines = listOf(recipe([[null, 'g', 'Salz'], [1, 'g', 'Mondstaub'], [240, 'g', 'Kichererbsen, gegart'], [1, 'Stück', 'Zwiebel'], [2, 'Stück', 'Äpfel'], [1, 'l', 'Milch']]));
  assert.deepEqual(lines.map(({ name, department }) => [name, department]), [
    ['Äpfel', 'Obst'],
    ['Zwiebel', 'Gemüse'],
    ['Milch', 'Milch, Eier und Käse'],
    ['Kichererbsen, gegart', known.find(({ name }) => name === 'Kichererbsen')!.department],
    ['Salz', 'Gewürze'],
    ['Mondstaub', OTHER],
  ]);
});

test('own entries keep their text, stand where they belong and are not added to anything', () => {
  const items = ['2 l Milch', 'Spülmittel', '3 Bananen', '500g Mehl', '1,5 kg Kartoffeln', '1 Kiste Mineralwasser', 'milch'].map((text, index) => ({ id: `eintrag-${index}`, text }));
  const lines = makeList(state([recipe([[1, 'l', 'Milch']])], { items }), shop);
  assert.deepEqual(lines.map(({ name, department }) => [name, department]), [
    ['3 Bananen', 'Obst'],
    ['1,5 kg Kartoffeln', 'Gemüse'],
    ['Milch', 'Milch, Eier und Käse'],
    ['2 l Milch', 'Milch, Eier und Käse'],
    ['milch', 'Milch, Eier und Käse'],
    ['500g Mehl', known.find(({ name }) => /^(Weizenm|M)ehl$/.test(name))!.department],
    ['1 Kiste Mineralwasser', 'Getränke'],
    ['Spülmittel', OTHER],
  ]);
  assert.deepEqual(['2 l Milch', '3 Gurken', '½ Brot', 'Milch', '3-4 EL Öl', '1 1/2 kg Mehl', '7Up'].map(leadingAmount), ['2 l ', '3 ', '½ ', '', '3-4 EL ', '1 1/2 kg ', '7']);
});

test('a ticked line opens again when more is needed or a unit is added', () => {
  const flour = (amount: number | null, unit: Unit = 'g') => recipe([[amount, unit, 'Mehl']]);
  const [line] = listOf(flour(500));
  const ticks = { [line!.key]: boughtOf(line!.amounts) };
  const isDone = (...recipes: ShoppingRecipe[]) => makeList(state(recipes, { ticks }), shop)[0]!.isDone;
  assert.equal(isDone(flour(500)), true);
  assert.equal(isDone(flour(0.5, 'kg')), true);
  assert.equal(isDone(flour(300)), true);
  assert.equal(isDone(flour(500), flour(null)), true);
  assert.equal(isDone(flour(500), flour(5)), false);
  assert.equal(isDone(flour(500), flour(1, 'EL')), false);
  // "etwas" was bought, but then it has to be 200 g.
  const some = { [line!.key]: boughtOf([]) };
  assert.equal(makeList(state([flour(null)], { ticks: some }), shop)[0]!.isDone, true);
  assert.equal(makeList(state([flour(200)], { ticks: some }), shop)[0]!.isDone, false);
  // A pack is a pack: 0.4 and later 0.9 of it.
  const [pack] = listOf(flour(0.4, 'Packung'));
  assert.equal(makeList(state([flour(0.9, 'Packung')], { ticks: { [pack!.key]: boughtOf(pack!.amounts) } }), shop)[0]!.isDone, true);
});

test('changes that have not arrived yet show at once, only at their own line', () => {
  const before = state([], { items: [{ id: 'eins', text: 'Eins' }], ticks: { 'zutat:mehl': {} }, tickedBy: { 'zutat:mehl': 'Ada', 'eigen:eins': 'Ada' } });
  const after = applyChanges(before, [
    { id: '1', type: 'add', item: { id: 'zwei', text: 'Zwei' } },
    { id: '2', type: 'tick', key: 'eigen:zwei', amounts: {} },
    { id: '3', type: 'tick', key: 'eigen:eins', amounts: {} },
    { id: '4', type: 'remove', itemId: 'eins' },
    { id: '5', type: 'add', item: { id: 'zwei', text: 'Zwei' } },
  ]);
  assert.deepEqual(after, { recipes: [], items: [{ id: 'zwei', text: 'Zwei' }], ticks: { 'zutat:mehl': {}, 'eigen:zwei': {} }, tickedBy: { 'zutat:mehl': 'Ada' } });
  assert.equal(before.items.length, 1);
});

