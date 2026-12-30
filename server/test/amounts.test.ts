import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Unit, formatAmount, fromBase, parseAmount, scale, toBase } from '../../shared/amounts.ts';

const show = (amount: number | null, unit: Unit, base = 4, portions = base) =>
  formatAmount(scale({ amount, unit }, base, portions));

test('the original portions show exactly what was entered', () => {
  assert.equal(show(0.5, 'kg'), '0,5 kg');
  assert.equal(show(1500, 'g'), '1500 g');
  assert.equal(show(33, 'g'), '33 g');
  assert.equal(show(1.25, 'l'), '1,25 l');
  assert.equal(show(2.5, 'Stück'), '2,5');
  for (const [amount, unit] of [[1.005, 'kg'], [0.333, 'l'], [0.001, 'kg'], [99999.999, 'kg'], [7.7, 'g']] as const) {
    assert.deepEqual(fromBase(toBase({ amount, unit }), unit), { amount, unit });
  }
});

test('g and ml are rounded to steps of 5 from 20 on, to whole numbers from 10 on, below to one digit', () => {
  assert.equal(show(33, 'g', 4, 8), '65 g');
  assert.equal(show(250, 'ml', 4, 3), '190 ml');
  assert.equal(show(20, 'g', 1, 1), '20 g');
  assert.equal(show(10, 'g', 1, 2), '20 g');
  assert.equal(show(79, 'g', 4, 1), '20 g');
  assert.equal(show(78, 'g', 4, 1), '20 g');
  assert.equal(show(77, 'g', 4, 1), '19 g');
  assert.equal(show(15, 'ml', 4, 3), '11 ml');
  assert.equal(show(19.6, 'g', 1, 2), '40 g');
  assert.equal(show(9.8, 'g', 1, 2), '20 g');
  assert.equal(show(10.4, 'g', 2, 2), '10,4 g', 'the original portions are not rounded');
  assert.equal(show(5.2, 'g', 1, 2), '10 g');
  assert.equal(show(3, 'g', 4, 6), '4,5 g', 'yeast');
  assert.equal(show(5, 'ml', 4, 3), '3,8 ml');
  assert.equal(show(3, 'g', 4, 8), '6 g');
  assert.equal(show(9.97, 'g', 2, 1), '5 g');
  assert.equal(show(4.99, 'ml', 1, 2), '10 ml');
  assert.equal(show(0.004, 'kg', 4, 1), '1 g');
  assert.equal(show(1, 'g', 20, 1), '0,1 g', 'never becomes zero');
});

test('kg and l appear from 1000 on and disappear below', () => {
  assert.equal(show(600, 'g', 4, 8), '1,2 kg');
  assert.equal(show(500, 'ml', 2, 4), '1 l');
  assert.equal(show(998, 'g', 1, 2), '1,995 kg');
  assert.equal(show(499, 'g', 1, 2), '1 kg');
  assert.equal(show(1, 'kg', 4, 2), '500 g');
  assert.equal(show(0.5, 'l', 4, 1), '125 ml');
  assert.equal(show(1000, 'g', 2, 4), '2 kg');
});

test('other units keep fractions and get a plural', () => {
  assert.equal(show(1, 'Zehe', 4, 6), '1,5 Zehen');
  assert.equal(show(2, 'Dose', 4, 2), '1 Dose');
  assert.equal(show(3, 'Stück', 4, 20), '15');
  assert.equal(show(1, 'Bund', 1, 20), '20 Bund');
  assert.equal(show(1, 'Prise', 3, 1), '0,33 Prise');
});

test('spoons are rounded to quarters and stay the same spoon', () => {
  assert.equal(show(1, 'EL', 4, 6), '1,5 EL');
  assert.equal(show(1, 'EL', 4, 5), '1,25 EL');
  assert.equal(show(1, 'TL', 3, 1), '0,25 TL');
  assert.equal(show(2, 'EL', 3, 4), '2,75 EL');
  assert.equal(show(1, 'TL', 20, 1), '0,25 TL', 'never less than a quarter');
  assert.equal(show(1, 'TL', 1, 20), '20 TL', 'does not become EL');
  assert.equal(show(0.3, 'EL', 4, 4), '0,3 EL', 'the original portions are not rounded');
  assert.equal(show(null, 'EL', 4, 8), 'etwas');
  assert.deepEqual(toBase({ amount: 2, unit: 'EL' }), { amount: 2, unit: 'EL' }, 'no ml');
});

test('an empty amount stays empty at any portions', () => {
  assert.equal(show(null, 'g'), 'etwas');
  assert.equal(show(null, 'kg', 4, 20), 'etwas');
  assert.equal(toBase({ amount: null, unit: 'kg' }).amount, null);
});

test('amounts are read with a comma and with a point', () => {
  assert.equal(parseAmount('1,5'), 1.5);
  assert.equal(parseAmount(' 1.5 '), 1.5);
  assert.equal(parseAmount(',5'), 0.5);
  assert.equal(parseAmount('0.125'), 0.125);
  assert.equal(parseAmount('1500'), 1500);
  assert.equal(parseAmount('  '), null);
  const fractions = { '1/2': 0.5, '1/4': 0.25, '3/4': 0.75, '1 1/2': 1.5, '2  3/4': 2.75, '½': 0.5, '¼': 0.25, '¾': 0.75, '1½': 1.5, '12 ¾': 12.75, '1 / 2': 0.5, '1\u20442': 0.5 };
  for (const [text, amount] of Object.entries(fractions)) assert.equal(parseAmount(text), amount, text);
  assert.throws(() => parseAmount('1/3'), /1\/2, 1\/4 und 3\/4/);
  for (const wrong of ['0', '-1', 'zwei', '1,5,5', '1/3', '11/2', '1/0', '0/2', '1 1', '1/2/2', '1,5 1/2', '½½', '-1/2', '1e3', '0,0001', '100001', '1.500']) {
    assert.throws(() => parseAmount(wrong), Error, wrong);
  }
});
