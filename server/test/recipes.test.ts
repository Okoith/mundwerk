import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cpSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { type TestContext, test } from 'node:test';
import { UNITS } from '../../shared/amounts.ts';
import { config } from '../src/config.ts';
import { openDatabase } from '../src/db.ts';
import { startCleanup } from '../src/cleanup.ts';
import { SearchIndex } from '../src/search.ts';
import { DAY, startApi } from './api-helpers.ts';
import { tempDir } from './helpers.ts';

const soup = (changes = {}) => ({
  title: 'Mondsuppe',
  description: '',
  minutes: 40,
  basePortions: 4,
  tags: ['Klassiker'],
  ingredients: [
    { amount: 0.5, unit: 'kg', name: 'Mondkartoffeln' },
    { amount: null, unit: 'g', name: 'Sternenstaub' },
  ],
  coverImageId: null,
  steps: [
    { text: 'Alles kochen.', imageId: null, ingredients: [] },
    { text: 'Umrühren.', imageId: null, ingredients: [] },
  ],
  ...changes,
});

async function kitchen(t: TestContext) {
  const api = await startApi(t);
  const [cook, other, admin] = [
    await api.member('Kochlöffel'),
    await api.member('Schneebesen'),
    await api.member('Topfdeckel', { isAdmin: true }),
  ];
  const put = (who: typeof cook, id: string, recipe: unknown, baseVersion: string | null = null) =>
    who.send('PUT', `/recipes/${id}`, { baseVersion, recipe });
  async function create(who = cook, changes = {}) {
    const reply = await put(who, randomUUID(), soup(changes));
    assert.equal(reply.status, 200);
    return reply.body;
  }
  const count = (table: string) => api.db.prepare(`SELECT count(*) FROM ${table}`).pluck().get();
  return { ...api, cook, other, admin, put, create, count };
}

test('a recipe comes back the way it was entered, newest first, for everyone', async (t) => {
  const { cook, other, create, clock, db } = await kitchen(t);
  const first = await create();
  clock.time += 1000;
  const second = await create(other, { title: 'Wolkenkuchen', description: 'Von Oma.\nMit Zucker.', minutes: null });

  const { body } = await other.send('GET', `/recipes/${first.id}`);
  const { id, updatedAt, author, canEdit, isFavorite, illustrationId, isPainting, illustration, originals, ...content } = body;
  assert.deepEqual([content, originals], [soup(), []]);
  assert.deepEqual([illustrationId, isPainting, illustration], [null, false, null]);
  assert.deepEqual([author.name, canEdit, isFavorite], ['Kochlöffel', false, false]);
  assert.equal((await cook.send('GET', `/recipes/${first.id}`)).body.canEdit, true);
  assert.deepEqual(db.prepare('SELECT amount, unit FROM ingredients WHERE recipe_id = ? AND position = 0').get(first.id), {
    amount: 500,
    unit: 'g',
  });
  const list = (await cook.send('GET', '/recipes')).body;
  assert.deepEqual(list.map((recipe: { id: string }) => recipe.id), [second.id, first.id]);
  assert.equal((await cook.send('GET', `/recipes/${second.id}`)).body.description, 'Von Oma.\nMit Zucker.');
});

test('without a login or with a foreign account nothing can be read or changed', async (t) => {
  const { cook, other, phone, create, put } = await kitchen(t);
  const recipe = await create();
  const stranger = phone();
  for (const [method, path] of [['GET', '/recipes'], ['GET', `/recipes/${recipe.id}`], ['GET', '/tags'], ['PUT', `/recipes/${recipe.id}`], ['DELETE', `/recipes/${recipe.id}`]]) {
    assert.equal((await stranger.send(method!, path!)).status, 401, `${method} ${path}`);
  }
  assert.equal((await put(other, recipe.id, soup({ title: 'Meins' }), recipe.updatedAt)).status, 403);
  assert.equal((await put(other, recipe.id, soup({ title: 'Meins' }))).status, 403);
  assert.equal((await other.send('DELETE', `/recipes/${recipe.id}`)).status, 403);
  assert.deepEqual((await cook.send('GET', `/recipes/${recipe.id}`)).body, recipe);
});

test('an admin may edit and delete every recipe, the author stays', async (t) => {
  const { cook, admin, create, put } = await kitchen(t);
  const recipe = await create();
  const changed = await put(admin, recipe.id, soup({ title: 'Mondsuppe, scharf' }), recipe.updatedAt);
  assert.equal(changed.status, 200);
  assert.deepEqual(changed.body.author, recipe.author);
  assert.equal((await admin.send('DELETE', `/recipes/${recipe.id}`)).status, 204);
  assert.equal((await cook.send('GET', `/recipes/${recipe.id}`)).status, 404);
});

test('a conflict overwrites nothing and shows the other version', async (t) => {
  const { cook, admin, create, put } = await kitchen(t);
  const recipe = await create();
  const theirs = (await put(admin, recipe.id, soup({ title: 'Neue Mondsuppe' }), recipe.updatedAt)).body;
  assert.notEqual(theirs.updatedAt, recipe.updatedAt, 'even within the same millisecond');

  const mine = await put(cook, recipe.id, soup({ title: 'Meine Mondsuppe' }), recipe.updatedAt);
  assert.equal(mine.status, 409);
  assert.equal(mine.body.code, 'recipe_conflict');
  assert.equal(mine.body.current.title, 'Neue Mondsuppe');
  assert.equal((await cook.send('GET', `/recipes/${recipe.id}`)).body.title, 'Neue Mondsuppe');
  assert.equal((await put(cook, recipe.id, soup({ title: 'Meine Mondsuppe' }), theirs.updatedAt)).status, 200);
});

test('saving twice creates one recipe, at once or after a lost answer', async (t) => {
  const { cook, put, count } = await kitchen(t);
  const id = randomUUID();
  const replies = await Promise.all([put(cook, id, soup()), put(cook, id, soup()), put(cook, id, soup())]);
  assert.deepEqual(replies.map(({ status }) => status), [200, 200, 200]);
  assert.deepEqual([count('recipes'), count('ingredients'), count('steps')], [1, 2, 2]);

  const [first] = replies;
  const change = () => put(cook, id, soup({ minutes: 45 }), first!.body.updatedAt);
  const changed = await change();
  assert.deepEqual((await change()).body, changed.body);
});

test('deleted recipes are gone for everyone, only admins find them in the trash', async (t) => {
  const { cook, other, admin, create, put, clock } = await kitchen(t);
  const recipe = await create(cook, { tags: ['Weltraum'] });
  assert.equal((await cook.send('DELETE', `/recipes/${recipe.id}`)).status, 204);

  for (const who of [cook, other, admin]) {
    assert.equal((await who.send('GET', `/recipes/${recipe.id}`)).status, 404);
    assert.deepEqual((await who.send('GET', '/recipes')).body, []);
    assert.deepEqual((await who.send('GET', '/tags')).body, []);
  }
  assert.equal((await put(cook, recipe.id, soup(), recipe.updatedAt)).status, 404);
  assert.equal((await put(cook, recipe.id, soup())).status, 404);
  assert.equal((await cook.send('DELETE', `/recipes/${recipe.id}`)).body.code, 'recipe_gone');
  assert.equal((await cook.send('GET', '/admin/trash')).status, 403);
  assert.equal((await cook.send('POST', `/admin/trash/${recipe.id}/restore`)).status, 403);

  clock.time += 10 * DAY;
  const [trashed] = (await admin.send('GET', '/admin/trash')).body;
  assert.deepEqual([trashed.id, trashed.daysLeft, trashed.author.name], [recipe.id, 20, 'Kochlöffel']);
  assert.equal((await admin.send('POST', `/admin/trash/${recipe.id}/restore`)).status, 204);
  assert.deepEqual((await cook.send('GET', `/recipes/${recipe.id}`)).body, recipe);
  assert.deepEqual((await admin.send('GET', '/admin/trash')).body, []);
  assert.equal((await admin.send('POST', `/admin/trash/${recipe.id}/restore`)).status, 404);
});

test('after 30 days a deleted recipe is removed for good while the server keeps running', async (t) => {
  const { cook, admin, create, clock, db, dataDir, count } = await kitchen(t);
  t.mock.timers.enable({ apis: ['setInterval'] });
  const log = t.mock.method(console, 'log', () => {});
  t.after(startCleanup({ db, dataDir, now: () => clock.time }));
  const recipe = await create(cook, { tags: ['Weltraum'] });
  const variant = await create(cook, { title: 'Variante', tags: [] });
  db.prepare('UPDATE recipes SET variant_of = ? WHERE id = ?').run(recipe.id, variant.id);
  await cook.send('DELETE', `/recipes/${recipe.id}`);

  clock.time += 30 * DAY - 1;
  t.mock.timers.tick(60 * 60 * 1000);
  assert.equal(count('recipes'), 2);
  assert.equal((await admin.send('GET', '/admin/trash')).body[0].daysLeft, 1);

  clock.time += 1;
  // The cleanup has not run yet, but the time is up.
  assert.deepEqual((await admin.send('GET', '/admin/trash')).body, []);
  assert.equal((await admin.send('POST', `/admin/trash/${recipe.id}/restore`)).status, 404);
  t.mock.timers.tick(60 * 60 * 1000);
  assert.deepEqual([count('recipes'), count('ingredients'), count('steps'), count('tags')], [1, 2, 2, 0]);
  assert.equal(db.prepare('SELECT variant_of FROM recipes').pluck().get(), null);
  assert.doesNotMatch(JSON.stringify(log.mock.calls.map((call) => call.arguments)), /Mondsuppe/);
});

test('every unit can be saved', async (t) => {
  const { create } = await kitchen(t);
  const ingredients = UNITS.map((unit) => ({ amount: 2, unit, name: `Zutat in ${unit}` }));
  assert.deepEqual((await create(undefined, { ingredients })).ingredients, ingredients);
});

test('recipes from step 1.3 survive the change for the new units', (t) => {
  const dataDir = tempDir(t);
  const before = tempDir(t);
  for (const name of ['001-accounts.sql', '002-recipes.sql']) cpSync(path.join(config.migrationsDir, name), path.join(before, name));
  const old = openDatabase(dataDir, before).db;
  old.exec(`
    INSERT INTO users (id, name, name_key, password_hash, created_at) VALUES ('u', 'Ärmel', 'ärmel', 'hash', '2026-01-01T00:00:00.000Z');
    INSERT INTO recipes (id, title, base_portions, author_id, created_at, updated_at) VALUES ('r', 'Mondsuppe', 4, 'u', 'x', 'x');
    INSERT INTO ingredients VALUES ('a', 'r', 0, 500, 'g', 'kg', 'Mondkartoffeln'), ('b', 'r', 1, NULL, 'Prise', 'Prise', 'Sternenstaub');
  `);
  const ingredients = old.prepare('SELECT * FROM ingredients').all();
  old.close();

  const { db } = openDatabase(dataDir, config.migrationsDir);
  assert.deepEqual(db.prepare('SELECT * FROM ingredients').all(), ingredients);
  db.exec("DELETE FROM recipes WHERE id = 'r'");
  assert.equal(db.prepare('SELECT count(*) FROM ingredients').pluck().get(), 0, 'ingredients still belong to their recipe');
  db.close();
});

test('the spoons of version 1.3.1 are kept', (t) => {
  const dataDir = tempDir(t);
  const before = tempDir(t);
  for (const name of ['001-accounts.sql', '002-recipes.sql', '003-spoon-units.sql']) cpSync(path.join(config.migrationsDir, name), path.join(before, name));
  const old = openDatabase(dataDir, before).db;
  old.exec(`
    INSERT INTO users (id, name, name_key, password_hash, created_at) VALUES ('u', 'Ärmel', 'ärmel', 'hash', '2026-01-01T00:00:00.000Z');
    INSERT INTO recipes (id, title, base_portions, author_id, created_at, updated_at) VALUES ('r', 'Mondsuppe', 4, 'u', 'x', 'x');
    INSERT INTO ingredients VALUES ('a', 'r', 0, 500, 'g', 'kg', 'Mondkartoffeln'), ('b', 'r', 1, 1.5, 'Esslöffel', 'Esslöffel', 'Senf'),
      ('c', 'r', 2, 2, 'Kochlöffel', 'Kochlöffel', 'Mehl');
  `);
  old.close();

  const { db } = openDatabase(dataDir, config.migrationsDir);
  assert.deepEqual(db.prepare('SELECT * FROM ingredients ORDER BY position').raw().all(), [
    ['a', 'r', 0, 500, 'g', 'kg', 'Mondkartoffeln'],
    ['b', 'r', 1, 1.5, 'EL', 'EL', 'Senf'],
    ['c', 'r', 2, 2, 'Stück', 'Stück', 'Kochlöffel Mehl'],
  ]);
  db.close();
});

test('a category is the same in any spelling, umlauts included', async (t) => {
  const { cook, other, create, put } = await kitchen(t);
  const first = await create(cook, { tags: ['Überbacken', 'Süß'] });
  const second = await create(other, { tags: ['ÜBERBACKEN', ' überbacken ', 'U\u0308berbacken', 'süß'] });
  assert.deepEqual(second.tags, ['Süß', 'Überbacken']);
  assert.deepEqual((await cook.send('GET', '/tags')).body, ['Süß', 'Überbacken']);

  // Nobody uses it any more, so a typo does not stay around forever.
  await put(cook, first.id, soup({ tags: [] }), first.updatedAt);
  await put(other, second.id, soup({ tags: ['Süß'] }), second.updatedAt);
  assert.deepEqual((await cook.send('GET', '/tags')).body, ['Süß']);
});

test('the server refuses what does not fit, and keeps the old version whole', async (t) => {
  const { cook, create, put, db, count } = await kitchen(t);
  const recipe = await create();
  const line = { amount: 1, unit: 'g', name: 'Mehl' };
  const wrong: Record<string, object> = {
    'no title': { title: '  ' },
    'title too long': { title: 'x'.repeat(121) },
    'title is no text': { title: { $ne: 1 } },
    'description too long': { description: 'x'.repeat(501) },
    'no portions': { basePortions: 0 },
    'too many portions': { basePortions: 21 },
    'half a portion': { basePortions: 1.5 },
    'minutes as text': { minutes: '30' },
    'negative minutes': { minutes: -1 },
    'other spoons': { ingredients: [{ ...line, unit: 'Kochlöffel' }] },
    'spelled out': { ingredients: [{ ...line, unit: 'Esslöffel' }] },
    'cups': { ingredients: [{ ...line, unit: 'Tasse' }] },
    'amount as text': { ingredients: [{ ...line, amount: '1' }] },
    'amount zero': { ingredients: [{ ...line, amount: 0 }] },
    'amount too large': { ingredients: [{ ...line, amount: 100001 }] },
    'amount without a name': { ingredients: [{ ...line, name: '' }] },
    'too many ingredients': { ingredients: Array(101).fill(line) },
    'ingredients are no list': { ingredients: 'Mehl' },
    'too many steps': { steps: Array(61).fill({ text: 'Rühren' }) },
    'step too long': { steps: [{ text: 'x'.repeat(2001) }] },
    'too many categories': { tags: Array.from({ length: 13 }, (_, index) => `Kategorie ${index}`) },
    'category too long': { tags: ['x'.repeat(25)] },
  };
  for (const [name, changes] of Object.entries(wrong)) {
    const reply = await put(cook, recipe.id, soup(changes), recipe.updatedAt);
    assert.equal(reply.status, 400, name);
    assert.ok(reply.body.error, name);
  }
  assert.equal((await put(cook, 'keine-id', soup())).status, 400);
  assert.equal((await cook.send('PUT', `/recipes/${randomUUID()}`, { baseVersion: 5, recipe: soup() })).status, 400);
  assert.equal((await cook.send('PUT', `/recipes/${randomUUID()}`)).status, 400);
  assert.equal((await put(cook, randomUUID(), soup({ steps: [{ text: 'x'.repeat(700_000) }] }))).status, 413);
  assert.deepEqual((await cook.send('GET', `/recipes/${recipe.id}`)).body, recipe);

  // Fails half way through writing.
  db.exec(`CREATE TRIGGER broken BEFORE INSERT ON steps BEGIN SELECT RAISE(ABORT, 'full'); END`);
  t.mock.method(console, 'error', () => {});
  assert.equal((await put(cook, recipe.id, soup({ title: 'Halb' }), recipe.updatedAt)).status, 500);
  assert.equal((await put(cook, randomUUID(), soup())).status, 500);
  assert.deepEqual((await cook.send('GET', `/recipes/${recipe.id}`)).body, recipe);
  assert.equal(count('recipes'), 1);
});

test('the largest allowed recipe fits, empty lines disappear', async (t) => {
  const { create } = await kitchen(t);
  const large = await create(undefined, {
    title: 'ß'.repeat(120),
    ingredients: Array(100).fill({ amount: 1, unit: 'Stück', name: '€'.repeat(120) }),
    steps: Array(60).fill({ text: '€'.repeat(2000) }),
  });
  assert.deepEqual([large.ingredients.length, large.steps.length], [100, 60]);
  const small = await create(undefined, {
    minutes: null,
    tags: [],
    ingredients: [{ amount: null, unit: 'g', name: ' ' }, { amount: null, unit: 'g', name: ' Salz \n fein ' }],
    steps: [{ text: ' ' }, { text: ' Erst so.\r\nDann so. ' }],
  });
  assert.deepEqual(small.ingredients, [{ amount: null, unit: 'g', name: 'Salz fein' }]);
  assert.deepEqual(small.steps, [{ text: 'Erst so.\nDann so.', imageId: null, ingredients: [] }]);
});

test('a database with accounts from step 1.2 keeps them', (t) => {
  const dataDir = tempDir(t);
  const before = tempDir(t);
  cpSync(path.join(config.migrationsDir, '001-accounts.sql'), path.join(before, '001-accounts.sql'));
  const old = openDatabase(dataDir, before).db;
  old
    .prepare('INSERT INTO users (id, name, name_key, password_hash, created_at) VALUES (?, ?, ?, ?, ?)')
    .run('1', 'Ärmel', 'ärmel', 'hash', '2026-01-01T00:00:00.000Z');
  const accounts = old.prepare('SELECT * FROM users').all();
  old.close();

  const { db, applied } = openDatabase(dataDir, config.migrationsDir);
  assert.deepEqual(applied, ['002-recipes.sql', '003-spoon-units.sql', '004-el-and-tl.sql', '005-images.sql', '006-search-and-favorites.sql', '007-description.sql', '008-mcp.sql', '009-drafts.sql', '010-tidying.sql', '011-illustrations.sql', '012-shopping.sql', '013-recipe-photos.sql', '014-push.sql', '015-shared-shopping.sql', '016-shopping-news.sql']);
  assert.deepEqual(db.prepare('SELECT * FROM users').all(), accounts);
  assert.equal(db.prepare('SELECT count(*) FROM recipes').pluck().get(), 0);
  db.close();
});

test('an older app neither removes a description nor loses its own field', async (t) => {
  const { cook, create, put } = await kitchen(t);
  const { description, ...old } = soup();
  assert.equal(description, '');
  const recipe = await create(cook, { description: 'Schmeckt am zweiten Tag besser.' });
  const reply = await put(cook, recipe.id, { ...old, title: 'Neu' }, recipe.updatedAt);
  assert.equal(reply.status, 400);
  assert.match(reply.body.error, /eine Beschreibung.*neue Version/);
  assert.equal((await cook.send('GET', `/recipes/${recipe.id}`)).body.description, 'Schmeckt am zweiten Tag besser.');
  // Removing it on purpose works.
  assert.equal((await put(cook, recipe.id, soup(), recipe.updatedAt)).body.description, '');

  for (const [origin, expected] of [['Oma', 'Von Oma'], ['von Oma', 'Von Oma'], [' ', ''], [undefined, '']]) {
    assert.equal((await put(cook, randomUUID(), { ...old, origin })).body.description, expected);
  }
});

test('the field for whom a recipe is from becomes its description', (t) => {
  const dataDir = tempDir(t);
  const before = tempDir(t);
  for (const name of readdirSync(config.migrationsDir)) {
    if (name < '007') cpSync(path.join(config.migrationsDir, name), path.join(before, name));
  }
  const old = openDatabase(dataDir, before).db;
  const time = '2026-01-01T00:00:00.000Z';
  old.prepare('INSERT INTO users (id, name, name_key, password_hash, created_at) VALUES (?, ?, ?, ?, ?)').run('u', 'Koch', 'koch', 'x', time);
  const add = old.prepare(
    `INSERT INTO recipes (id, title, origin, base_portions, author_id, created_at, updated_at, deleted_at) VALUES (?, 'Suppe', ?, 4, 'u', '${time}', '${time}', ?)`,
  );
  const cases: [string, string][] = [['', ''], ['   ', ''], ['Oma', 'Von Oma'], [' Tante Übermut ', 'Von Tante Übermut'], ['von Oma', 'Von Oma'], ['Von Opa', 'Von Opa'], ['Vonstein', 'Von Vonstein'], ["O'Kelly; 100%", "Von O'Kelly; 100%"], ['x'.repeat(60), `Von ${'x'.repeat(60)}`]];
  cases.forEach(([origin], index) => add.run(String(index), origin, null));
  add.run('trash', 'Oma', time);
  old.prepare("INSERT INTO steps (id, recipe_id, position, text) VALUES ('s', '2', 0, 'Kochen.')").run();
  old.prepare("INSERT INTO favorites (user_id, recipe_id, created_at) VALUES ('u', '2', ?)").run(time);
  old.close();

  const { db, applied } = openDatabase(dataDir, config.migrationsDir);
  t.after(() => db.close());
  assert.deepEqual(applied, ['007-description.sql', '008-mcp.sql', '009-drafts.sql', '010-tidying.sql', '011-illustrations.sql', '012-shopping.sql', '013-recipe-photos.sql', '014-push.sql', '015-shared-shopping.sql', '016-shopping-news.sql']);
  const description = db.prepare('SELECT description FROM recipes WHERE id = ?').pluck();
  cases.forEach(([origin, expected], index) => assert.equal(description.get(String(index)), expected, origin));
  assert.equal(description.get('trash'), 'Von Oma');
  // Otherwise everybody with an open editor would be told that someone else changed the recipe.
  assert.equal(db.prepare('SELECT count(*) FROM recipes WHERE updated_at <> ?').pluck().get(time), 0);
  assert.equal(db.prepare('SELECT count(*) FROM steps').pluck().get(), 1);
  assert.equal(db.prepare('SELECT count(*) FROM favorites').pluck().get(), 1);
  new SearchIndex(db).rebuild();
  assert.deepEqual(new SearchIndex(db).find('übermut'), ['3']);
});

test('a step keeps what it needs, and empty lines do not mix it up', async (t) => {
  const { cook, put, create, count } = await kitchen(t);
  const steps = [
    { text: 'Kochen.', imageId: null, ingredients: [{ index: 2, share: null }, { index: 1, share: 0.3333 }] },
    { text: ' ', imageId: null, ingredients: [{ index: 1, share: 0.1 }] },
    { text: 'Essen.', imageId: null, ingredients: [{ index: 1, share: 0.6667 }, { index: 0, share: 1 }] },
  ];
  const ingredients = [{ amount: null, unit: 'g', name: ' ' }, { amount: 1, unit: 'kg', name: 'Mondkartoffeln' }, { amount: null, unit: 'g', name: 'Salz' }];
  const recipe = await create(cook, { ingredients, steps });
  const expected = [[{ index: 1, share: null }, { index: 0, share: 0.3333 }], [{ index: 0, share: 0.6667 }]];
  const { body } = await cook.send('GET', `/recipes/${recipe.id}`);
  assert.deepEqual(body.steps.map((step: { ingredients: object[] }) => step.ingredients), expected);

  // Only this has changed, and it counts as a change.
  const changed = { ...body, steps: [body.steps[0], { ...body.steps[1], ingredients: [] }] };
  assert.notEqual((await put(cook, recipe.id, changed, body.updatedAt)).body.updatedAt, body.updatedAt);
  assert.equal(count('step_ingredients'), 2);

  const wrong = [[{ index: 5, share: 1 }], [{ index: 0.5, share: 1 }], [{ index: 0, share: 2 }], [{ index: 0, share: 0 }], [{ index: 0, share: 1 }, { index: 0, share: null }], 'alle', [null]];
  for (const list of wrong) assert.equal((await put(cook, randomUUID(), soup({ steps: [{ text: 'Kochen.', imageId: null, ingredients: list }] }))).status, 400, JSON.stringify(list));
  const tooMuch = [1, 2].map(() => ({ text: 'Kochen.', imageId: null, ingredients: [{ index: 0, share: 0.6 }] }));
  assert.match((await put(cook, randomUUID(), soup({ steps: tooMuch }))).body.error, /mehr als ihrer ganzen Menge/);
});

test('an app that does not know ingredients per step cannot remove them unnoticed', async (t) => {
  const { cook, put, create } = await kitchen(t);
  const old = { steps: [{ text: 'Alles kochen.', imageId: null }] };
  // Nothing to lose here.
  const plain = await create();
  assert.equal((await put(cook, plain.id, soup(old), plain.updatedAt)).status, 200);

  const recipe = await create(cook, { steps: [{ text: 'Kochen.', imageId: null, ingredients: [{ index: 0, share: 1 }] }] });
  const reply = await put(cook, recipe.id, soup(old), recipe.updatedAt);
  assert.deepEqual([reply.status, /Zutaten bei den Schritten.*neue Version/.test(reply.body.error)], [400, true]);
  assert.equal((await put(cook, recipe.id, soup(), recipe.updatedAt)).status, 200);
});
