import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { findDurations } from '../../shared/durations.ts';
import { parseIngredients } from '../../shared/ingredient-list.ts';
import { createVocabulary, describeSteps, readSteps } from '../../shared/step-details.ts';

const vocabulary = createVocabulary(parseIngredients(readFileSync(new URL('../../daten/zutaten.csv', import.meta.url), 'utf8')));

/** The ingredients found per step, with a star if their amount is shown. */
const found = (names: string[], ...texts: string[]) =>
  readSteps(names.map((name) => ({ name })), texts.map((text) => ({ text })), vocabulary).map(({ ingredients }) =>
    ingredients.map(({ index, showAmount }) => names[index] + (showAmount ? '*' : '')).join(', '),
  );

const table = (cases: [string[], string, string][]) => {
  for (const [names, text, expected] of cases) assert.deepEqual(found(names, text), [expected], `${names.join(' + ')}: ${text}`);
};

test('finds singular, plural and synonyms', () => {
  table([
    [['Zwiebel'], 'Zwiebeln würfeln.', 'Zwiebel*'],
    [['Zwiebeln'], 'Eine Zwiebel würfeln.', 'Zwiebeln*'],
    [['Lauch'], 'Porree in Ringe schneiden.', 'Lauch*'],
    [['Porree'], 'Den Lauch waschen.', 'Porree*'],
    [['Karotten'], 'Die Möhren schälen, dann die Karotte raspeln.', 'Karotten*'],
    [['Ei'], 'Die Eier trennen.', 'Ei*'],
    [['Äpfel'], 'Mit den Äpfeln belegen.', 'Äpfel*'],
    [['Mehl'], 'Die Hälfte des Mehls sieben.', 'Mehl*'],
    [['Schwarzer Pfeffer'], 'Mit Pfeffer würzen.', 'Schwarzer Pfeffer*'],
    [['Knoblauch'], 'Zwei Knoblauchzehen pressen.', 'Knoblauch*'],
    [['Feta'], 'Feta-Käse zerbröseln.', 'Feta*'],
    [['Creme fraiche'], 'Crème fraîche unterrühren.', 'Creme fraiche*'],
    [['Speiseöl'], 'ÖL ERHITZEN.', 'Speiseöl*'],
    [['Öl'], 'öl erhitzen', 'Öl*'],
    [['Mondkartoffeln'], 'Jede Mondkartoffel schälen.', 'Mondkartoffeln*'],
  ]);
});

test('understands what people write behind and before an ingredient', () => {
  table([
    [['Zwiebeln, fein gehackt'], 'Zwiebeln anbraten.', 'Zwiebeln, fein gehackt*'],
    [['mehligkochende Kartoffeln (groß)'], 'Kartoffeln kochen.', 'mehligkochende Kartoffeln (groß)*'],
    [['Mehl Type 405'], 'Mehl sieben.', 'Mehl Type 405*'],
    [['Eier Größe M'], 'Eier schlagen.', 'Eier Größe M*'],
    [['Tomaten in Öl'], 'Tomaten hacken.', 'Tomaten in Öl*'],
    [['Butter oder Margarine'], 'Margarine schmelzen.', 'Butter oder Margarine*'],
    [['Salz und Pfeffer'], 'Mit Salz und Pfeffer würzen.', 'Salz und Pfeffer*'],
    [['Rote Linsen'], 'Linsen waschen.', 'Rote Linsen*'],
    [['Rote Linsen'], 'Mit den roten Linsen mischen.', 'Rote Linsen*'],
    [['Curry Paste'], 'Currypaste anrösten.', 'Curry Paste*'],
  ]);
});

test('shows nothing rather than something wrong', () => {
  table([
    [['Lauch'], 'Schnittlauch hacken. Knoblauch pressen, Bärlauch dazu, Lauchzwiebeln auch.', ''],
    [['Schnittlauch'], 'Lauch waschen.', ''],
    [['Zucker'], 'Vanillezucker und Puderzucker mischen.', ''],
    [['Sahne'], 'Saure Sahne einrühren. Mit saurer Sahne servieren.', ''],
    [['Ei'], 'Ein Eis essen, mit Eigelb bestreichen, eine Einlage.', ''],
    [['Wasser'], 'Im Wasserbad schmelzen, Nudelwasser aufheben.', ''],
    [['Tomaten'], 'Tomatenmark anrösten.', ''],
    [['Tomaten in Öl'], 'Öl erhitzen.', ''],
    [['Curry Paste'], 'Mit Curry würzen.', ''],
    [['Zwiebel'], 'Zwiebel- und Lauchringe auflegen.', ''],
    [['Pfeffer', 'Butter'], 'Alles pfeffern. Pfeffern und die Form buttern.', ''],
    [['Reis'], 'Vor der Reise kreisen lassen.', ''],
    [['Salz', 'Pfeffer'], 'Noch kein Salz zugeben, ohne Salz und Pfeffer kochen.', ''],
    [['Butter', 'Margarine'], 'Statt Butter geht Margarine.', 'Margarine*'],
    [['Curry'], 'Das Curry köcheln lassen.', ''],
    [['Curry'], 'Curry darüber streuen.', 'Curry*'],
    // Which one of them?
    [['Zwiebel'], 'Die roten Zwiebeln schneiden.', ''],
    [['Zwiebel', 'Rote Zwiebel'], 'Die roten Zwiebeln schneiden.', 'Rote Zwiebel*'],
    [['Zwiebel', 'Rote Zwiebel'], 'Zwiebeln schneiden.', ''],
    [['Zwiebel', 'Rote Zwiebel'], 'Rote Zwiebeln schneiden.', 'Rote Zwiebel*'],
    [['Gemüsebrühe', 'Rinderbrühe'], 'Brühe angießen.', ''],
    [['Gemüsebrühe'], 'Brühe angießen.', 'Gemüsebrühe*'],
    // Clear enough, although one word is part of the other.
    [['Lauch', 'Schnittlauch'], 'Lauch anbraten.', 'Lauch*'],
    [[''], 'Kochen.', ''],
    [['!!!', '123'], '123 mal rühren!!!', ''],
    [['Salz'], '', ''],
  ]);
});

test('an ingredient in several steps, or twice in the list, has no amount', () => {
  assert.deepEqual(found(['Zwiebeln', 'Öl', 'Salz'], 'Zwiebeln in Öl anbraten.', 'Zwiebel und Salz zugeben, Salz auflösen.', 'Servieren.'), [
    'Zwiebeln, Öl*',
    'Zwiebeln, Salz*',
    '',
  ]);
  assert.deepEqual(found(['Butter', 'Mehl', 'Butter'], 'Butter und Mehl kneten.'), ['Butter, Mehl*']);
  assert.deepEqual(found(['Zwiebel', 'Rote Zwiebel'], 'Rote Zwiebeln schneiden.', 'Zwiebeln anbraten.'), ['Rote Zwiebel', '']);
  assert.deepEqual(found(['Möhre', 'Karotte'], 'Karotten reiben.'), ['Möhre']);
  assert.deepEqual(found(['Salz und Pfeffer'], 'Salz ins Wasser.', 'Mit Pfeffer würzen.'), ['Salz und Pfeffer', 'Salz und Pfeffer']);
});

test('without the list only the times are shown', () => {
  assert.deepEqual(readSteps([{ name: 'Salz' }], [{ text: 'Salz 5 Minuten lösen.' }]), [
    { ingredients: [], durations: [{ text: '5 Minuten', seconds: 300, maxSeconds: 300 }] },
  ]);
});

test('finds times', () => {
  const cases: [string, ...[string, number, number?][]][] = [
    ['25 Minuten backen.', ['25 Minuten', 1500]],
    ['1 Stunde ruhen lassen', ['1 Stunde', 3600]],
    ['Etwa 1,5 Std. garen.', ['1,5 Std.', 5400]],
    ['10 bis 15 Minuten', ['10 bis 15 Minuten', 600, 900]],
    ['10-15 Min. und 10 – 15 min', ['10 – 15 min', 600, 900]],
    ['30 Minuten bis 1 Stunde', ['30 Minuten bis 1 Stunde', 1800, 3600]],
    ['1 Stunde und 30 Minuten', ['1 Stunde und 30 Minuten', 5400]],
    ['1 Std. 30 Min. schmoren', ['1 Std. 30 Min.', 5400]],
    ['Bei 180 Grad 25 Minuten', ['25 Minuten', 1500]],
    ['5 Minuten rühren, 1 Stunde kühlen.', ['5 Minuten', 300], ['1 Stunde', 3600]],
    ['Eine halbe Stunde warten, 1½ Stunden backen, 1 1/2 h', ['Eine halbe Stunde', 1800], ['1 1/2 h', 5400]],
    ['Zwei Minuten, 30 Sekunden', ['Zwei Minuten', 120], ['30 Sekunden', 30]],
    ['Ruhezeit:25 Minuten.', ['25 Minuten', 1500]],
  ];
  for (const [text, ...expected] of cases) {
    assert.deepEqual(findDurations(text), expected.map(([text, seconds, maxSeconds = seconds]) => ({ text, seconds, maxSeconds })), text);
  }
});

test('does not take everything with a number for a time', () => {
  for (const text of [
    '',
    '200 g Mehl, 2 Eier',
    'Alle 5 Minuten umrühren.',
    'alle 10 bis 15 Minuten wenden',
    '5-Minuten-Terrine',
    'ein 20-minütiges Bad',
    '0 Minuten',
    '15 bis 10 Minuten',
    '1.500 Minuten',
    '3 Minutensteaks',
    '2 Stundengläser',
    '10 Min-Steaks',
    'Nach Minuten fertig, minutenlang rühren.',
    '5 hübsche Teller',
    '100000 Stunden',
    '9'.repeat(400) + ' Stunden',
  ]) {
    assert.deepEqual(findDurations(text), [], text.slice(0, 40));
  }
});

test('stays fast with the largest recipe and with strange texts', () => {
  const start = performance.now();
  const names = Array.from({ length: 100 }, (_, index) => `Zutat ${'abcdefghij'[index % 10]}${index} Zwiebeln`);
  readSteps(names.map((name) => ({ name })), Array(60).fill({ text: 'Rote Zwiebeln, eine 1 '.repeat(90) }), vocabulary);
  findDurations('1 '.repeat(1000));
  findDurations('1 bis '.repeat(330));
  findDurations('9'.repeat(2000));
  assert.ok(performance.now() - start < 1500);
});

test('what was said about a step comes before what its text lets one assume', () => {
  const ingredients = [{ name: 'Mehl' }, { name: 'Butter' }, { name: 'Zucker' }];
  const steps = [
    { text: 'Alles Trockene mischen.', ingredients: [{ index: 0, share: 0.75 }, { index: 2, share: null }] },
    { text: 'Butter und Mehl dazugeben.', ingredients: [] },
  ];
  assert.deepEqual(describeSteps(ingredients, steps, vocabulary).map((step) => step.ingredients), [
    [{ index: 0, showAmount: true, share: 0.75 }, { index: 2, showAmount: false, share: 1 }],
    // How much flour is left for here, nobody knows.
    [{ index: 1, showAmount: true, share: 1 }, { index: 0, showAmount: false, share: 1 }],
  ]);
  assert.equal(describeSteps(ingredients, steps)[0]!.ingredients.length, 2);
});
