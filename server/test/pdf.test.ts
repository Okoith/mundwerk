import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { type TestContext, mock, test } from 'node:test';
import PDFDocument from 'pdfkit';
import sharp from 'sharp';
import { pdfFileName } from '../../shared/pdf.ts';
import { imagesPath, uploadsPath } from '../src/paths.ts';
import { type PdfRecipe, drawRecipe } from '../src/pdf-layout.ts';
import { describeRecipe } from '../src/recipe-pdf.ts';
import { type Phone, startApi } from './api-helpers.ts';

const picture = await sharp({ create: { width: 40, height: 30, channels: 3, background: 'red' } }).jpeg().toBuffer();
const step = (text = 'Rühren und warten.', withPicture = false) => ({ text, picture: withPicture ? picture : null });
const soup: PdfRecipe = {
  title: 'Mondsuppe',
  author: 'Topflappen',
  description: 'Schmeckt bei Vollmond.',
  facts: ['4 Portionen', '35 Minuten'],
  picture,
  ingredients: [{ amount: '500 g', name: 'Mondkartoffeln' }],
  steps: [step()],
};

interface Mark {
  page: number;
  x: number;
  y: number;
  text?: string;
}

/** Draws it and tells what stands where. Texts are encoded in the file itself. */
async function draw(recipe: Partial<PdfRecipe>) {
  const marks: Mark[] = [];
  const pages: unknown[] = [];
  const prototype = PDFDocument.prototype as unknown as Record<'text' | 'image', (...args: unknown[]) => unknown>;
  const spy = (name: 'text' | 'image') => {
    const original = prototype[name];
    return mock.method(prototype, name, function (this: { page: unknown }, what: unknown, x: number, y: number, options: unknown) {
      if (!pages.includes(this.page)) pages.push(this.page);
      marks.push({ page: pages.indexOf(this.page), x, y, ...(name === 'text' ? { text: what as string } : {}) });
      return original.call(this, what, x, y, options);
    });
  };
  const spies = [spy('text'), spy('image')];
  const chunks: Buffer[] = [];
  try {
    await drawRecipe({ ...soup, ...recipe }, async (document) => {
      for await (const chunk of document as unknown as AsyncIterable<Buffer>) chunks.push(chunk);
    });
  } finally {
    for (const { mock } of spies) mock.restore();
  }
  // In the order they were first used, which for these recipes is the order in the file.
  const texts = marks.filter((mark): mark is Mark & { text: string } => mark.text !== undefined);
  const find = (text: string) => texts.find((mark) => mark.text === text);
  return { file: Buffer.concat(chunks), texts, pictures: marks.filter(({ text }) => text === undefined), find, all: texts.map(({ text }) => text) };
}

test('has everything, with the name of whoever wrote it, and footers', async () => {
  const { file, all, pictures } = await draw({ steps: [step('Eins.', true), step('Zwei.')] });
  assert.equal(file.subarray(0, 5).toString(), '%PDF-');
  for (const text of ['Mondsuppe', 'Von Topflappen', 'Schmeckt bei Vollmond.', '4 Portionen', '35 Minuten', 'Zutaten', '500 g', 'Mondkartoffeln', 'So geht’s', 'Eins.', 'Zwei.', 'Seite 1 von 1']) {
    assert.ok(all.includes(text), text);
  }
  assert.equal(pictures.length, 2);
  assert.match(file.toString('latin1'), /\/FontFile2/);
});

test('what is missing leaves no gap', async () => {
  const [full, bare] = [await draw({}), await draw({ picture: null, description: '', facts: ['4 Portionen'] })];
  assert.ok(bare.find('Zutaten')!.y < full.find('Zutaten')!.y - 40);
  assert.equal(bare.pictures.length, 0);
  // A name of this length needs two lines next to a picture and one without.
  const title = 'Mondsuppe mit Sternenstaub';
  const heads = async (recipe: Partial<PdfRecipe>) => (await draw({ title, ...recipe })).texts.filter(({ text, y }) => text === title && y < 800).length;
  assert.deepEqual([await heads({}), await heads({ picture: null })], [0, 1]);
  const without = await draw({ ingredients: [] });
  assert.equal(without.find('Zutaten'), undefined);
  assert.equal(without.find('So geht’s')!.x, without.find('Von Topflappen')!.x);
  assert.equal((await draw({ steps: [] })).find('So geht’s'), undefined);
});

test('a step stays in one piece together with its photo', async () => {
  const text = 'Alles gut verrühren und dann eine ganze Weile auf den Mond warten. '.repeat(3);
  const { texts, pictures } = await draw({ steps: Array.from({ length: 25 }, () => step(text, true)) });
  const numbers = texts.filter(({ text }) => /^\d+$/.test(text));
  assert.equal(numbers.length, 25);
  const photos = pictures.slice(1);
  assert.equal(photos.length, 25);
  for (const [index, photo] of photos.entries()) {
    const next = photos[index + 1];
    assert.equal(photo.page, numbers[index]!.page);
    assert.ok(photo.y + 93 < 800);
    // Its lines are between its photo and the next one.
    const own = texts.filter(({ page, x, y, text }) => page === photo.page && x > 80 && !/^Seite|Mondkart/.test(text) && y > photo.y && (next?.page !== photo.page || y < next.y));
    assert.ok(own.some(({ text }) => text.startsWith('Alles gut')), `step ${index + 1}`);
    assert.ok(own.some(({ text }) => text.endsWith('warten.')), `step ${index + 1}`);
  }
  assert.ok(texts.some(({ text }) => /^Seite 5 von \d$/.test(text)));
});

test('only a step longer than a page is divided, and nothing of it gets lost', async () => {
  const words = Array.from({ length: 900 }, (_, index) => `wort${index}`);
  const { texts } = await draw({ ingredients: [], steps: [step('Kurz.'), step(words.join(' '), true)] });
  const lines = texts.filter(({ text }) => text.startsWith('wort'));
  assert.deepEqual(lines.map(({ text }) => text).join(' ').split(' '), words);
  assert.ok(new Set(lines.map(({ page }) => page)).size > 1);
  assert.ok(lines.every(({ y }) => y < 800));
});

test('a heading is never alone at the end of a page', async () => {
  for (let length = 0; length <= 45; length += 3) {
    const description = Array(length).fill('Zeile').join('\n');
    const { find, texts } = await draw({ description });
    const [ingredients, steps] = [find('Zutaten')!, find('So geht’s')!];
    assert.equal(find('500 g')!.page, ingredients.page);
    assert.equal(find('Rühren und warten.')!.page, steps.page);
    assert.ok(texts.every(({ y }) => y < 822));
  }
});

test('100 ingredients go on over several pages, long words fit in', async () => {
  const ingredients = Array.from({ length: 100 }, (_, index) => ({ amount: '2,25 Packungen', name: `Zutat${index}` }));
  ingredients.push({ amount: '1', name: 'Donaudampfschifffahrtsgesellschaftskapitänsmehl' });
  const { texts, all } = await draw({ ingredients });
  assert.equal(all.filter((text) => /^Zutat\d/.test(text)).length, 100);
  assert.ok(texts.filter(({ text }) => /^Zutat\d/.test(text)).every(({ y }) => y < 790));
  assert.ok(all.join('').includes('schiff') || all.some((text) => text.startsWith('Donau')));
});

test('letters of other languages stay, emojis go', async () => {
  const { all } = await draw({ title: 'Šlehačka 🍮 & Борщ', description: '½ Tasse 👩‍🍳😋 geht nicht. 汤\n1 ⁄ 2 x 3', picture: null });
  assert.equal(all.slice(1, 3).join(''), 'Šlehačka & Борщ');
  assert.ok(all.includes('½ Tasse geht nicht. ?'));
  assert.ok(all.includes('1 ⁄ 2 x 3'));
});

test('file names work everywhere', () => {
  const names = ['Mondsuppe', 'Omas "beste" Suppe: 1/2 scharf?', '  .versteckt.  ', '🍮', '', 'a\\b|c<d>e*f', 'Käsespätzle\nextra', '100 % Mais #1', 'x'.repeat(120)];
  assert.deepEqual(names.map(pdfFileName), ['Mondsuppe.pdf', 'Omas beste Suppe 1 2 scharf.pdf', 'versteckt.pdf', 'Rezept.pdf', 'Rezept.pdf', 'a b c d e f.pdf', 'Käsespätzle extra.pdf', '100 Mais 1.pdf', `${'x'.repeat(80)}.pdf`]);
});

async function kitchen(t: TestContext) {
  const api = await startApi(t);
  const [cook, other] = [await api.member('Topflappen'), await api.member('Nudelholz')];
  const id = randomUUID();
  const recipe = { title: 'Mondsuppe: Omas "beste"', description: '', minutes: 1, basePortions: 4, tags: ['Schnell'], coverImageId: null, ingredients: [{ amount: 500, unit: 'g', name: 'Mondkartoffeln' }], steps: [{ text: 'Rühren.', imageId: null }] };
  const { status } = await cook.send('PUT', `/recipes/${id}`, { baseVersion: null, recipe });
  assert.equal(status, 200);
  const get = async (who: Pick<Phone, 'cookie'>, query = '', which = id) => {
    const response = await fetch(`${api.url}/api/recipes/${which}/pdf${query}`, { headers: { Cookie: who.cookie } });
    return { status: response.status, headers: response.headers, body: Buffer.from(await response.arrayBuffer()) };
  };
  return { ...api, cook, other, id, get };
}

test('everyone who is logged in gets it, nobody else, and nothing of it stays', async (t) => {
  const { cook, other, phone, id, get, dataDir } = await kitchen(t);
  for (const who of [cook, other]) {
    const { status, headers, body } = await get(who, '?portions=6');
    assert.equal(status, 200);
    assert.equal(headers.get('content-type'), 'application/pdf');
    assert.match(headers.get('content-disposition')!, /^attachment; filename="Mondsuppe Omas beste\.pdf"/);
    assert.equal(headers.get('cache-control'), 'no-store');
    assert.equal(body.subarray(0, 5).toString(), '%PDF-');
  }
  const stranger = await get(phone());
  assert.equal(stranger.status, 401);
  assert.equal(stranger.body.includes('%PDF-'), false);
  assert.deepEqual(fs.readdirSync(uploadsPath(dataDir)), []);
  for (const query of ['?portions=0', '?portions=21', '?portions=x', '?portions=1.5', '?portions=1&portions=2']) assert.equal((await get(cook, query)).status, 400, query);
  assert.equal((await get(cook, '', randomUUID())).status, 404);
  await cook.send('DELETE', `/recipes/${id}`);
  assert.equal((await get(cook)).status, 404);
});

test('has the amounts for the chosen portions, "Von" also for the own recipe, and the photo before the painted picture', async (t) => {
  const { cook, id } = await kitchen(t);
  const recipe = (await cook.send('GET', `/recipes/${id}`)).body;
  const [photo, painted] = [randomUUID(), randomUUID()];
  const job = describeRecipe({ ...recipe, coverImageId: null, illustrationId: painted }, 1, '/data');
  assert.deepEqual([job.author, job.facts, job.ingredients], ['Topflappen', ['1 Portion', '1 Minute'], [{ amount: '125 g', name: 'Mondkartoffeln' }]]);
  assert.equal(job.cover, path.join(imagesPath('/data'), `${painted}.webp`));
  assert.equal(describeRecipe({ ...recipe, coverImageId: photo, illustrationId: painted }, 1, '/data').cover, path.join(imagesPath('/data'), `${photo}.webp`));
  // Neither the empty plate nor "Bild wird gerade gemalt".
  assert.equal(describeRecipe({ ...recipe, isPainting: true }, 1, '/data').cover, null);
  assert.equal(JSON.stringify(job).includes('Schnell'), false);
});
