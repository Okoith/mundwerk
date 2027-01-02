import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cpSync } from 'node:fs';
import path from 'node:path';
import { type TestContext, test } from 'node:test';
import { createApp } from '../src/app.ts';
import { startCleanup } from '../src/cleanup.ts';
import { config } from '../src/config.ts';
import { openDatabase } from '../src/db.ts';
import { SearchIndex } from '../src/search.ts';
import { DAY, type Phone, startApi, testServices } from './api-helpers.ts';
import { tempDir } from './helpers.ts';

async function kitchen(t: TestContext) {
  const api = await startApi(t);
  const [cook, other] = [await api.member('Jörg Löffel'), await api.member('Nudelholz')];
  const admin = await api.member('Teekessel', { isAdmin: true });
  const ids = new Map<string, string>();
  async function save(title: string, more = {}, who: Phone = cook, baseVersion: string | null = null) {
    api.clock.time += 1000;
    const id = ids.get(title) ?? randomUUID();
    ids.set(title, id);
    const recipe = { title, description: '', minutes: null, basePortions: 4, tags: [], coverImageId: null, ingredients: [], steps: [], ...more };
    const reply = await who.send('PUT', `/recipes/${id}`, { baseVersion, recipe });
    assert.equal(reply.status, 200);
    return reply.body;
  }
  const search = async (query: string) => {
    const reply = await other.send('GET', `/search?q=${encodeURIComponent(query)}`);
    assert.equal(reply.status, 200, query);
    return reply.body.map((recipe: { title: string }) => recipe.title);
  };
  return { ...api, cook, other, admin, save, search };
}

const ingredient = (name: string) => ({ amount: null, unit: 'g', name });

test('finds dish, ingredient, category, description and author, also parts of words', async (t) => {
  const { save, search, other } = await kitchen(t);
  await save('Käsekuchen', { description: 'Von Tante\nÜbermut', tags: ['Süßes'], ingredients: [ingredient('Magerquark')] });
  await save('Eiersalat', { ingredients: [ingredient('Schnittlauch'), ingredient('Öl')] }, other);

  for (const query of ['Kuchen', 'KUCHEN', 'käse', 'kase', 'Kaese', 'KÄSEKUCHEN', 'quark', 'süß', 'suess', 'sues', 'übermut', 'uebermut', 'Löffel', 'loeffel', 'jorg']) {
    assert.deepEqual(await search(query), ['Käsekuchen'], query);
  }
  assert.deepEqual(await search('Ka\u0308se'), ['Käsekuchen'], 'umlaut typed as two characters');
  assert.deepEqual(await search('kuchen quark  löffel'), ['Käsekuchen'], 'words from different places');
  assert.deepEqual(await search('kuchen lauch'), []);
  // Short ones count at the beginning of words.
  assert.deepEqual(await search('k'), ['Käsekuchen']);
  assert.deepEqual(await search('ei'), ['Eiersalat']);
  assert.deepEqual(await search('öl'), ['Eiersalat']);
  assert.deepEqual(await search('nu'), ['Eiersalat']);
  assert.deepEqual(await search('rk'), []);
});

test('dishes with the word in their name come first, then the newest', async (t) => {
  const { save, search } = await kitchen(t);
  await save('Tomatensuppe');
  await save('Tomatenbrot');
  await save('Nudeln', { ingredients: [ingredient('Tomaten')] });
  assert.deepEqual(await search('tomate'), ['Tomatenbrot', 'Tomatensuppe', 'Nudeln']);
  assert.deepEqual(await search('to'), ['Tomatenbrot', 'Tomatensuppe', 'Nudeln']);
});

test('special characters never cause an error', async (t) => {
  const { save, search, other } = await kitchen(t);
  await save("Mac'n'Cheese 100%");
  for (const query of ['', ' ', '"', "'", '*', '%', '_', '%%%', '()', '-', ':', '\\', '🍲', '\u0000', '"""', '´´´']) {
    assert.deepEqual(await search(query), [], query);
  }
  for (const query of ['mac*', '"mac"', 'mac OR', 'title:mac', 'NEAR(mac', 'mac AND', "mac' --", '100%', 'mac-', '^mac', 'c%e']) await search(query);
  assert.deepEqual(await search('"mac"*'), ["Mac'n'Cheese 100%"]);
  assert.deepEqual(await search('100%'), ["Mac'n'Cheese 100%"]);
  await search('x'.repeat(5000));
  await search('ab cde '.repeat(500));
  for (const path of ['/search', '/search?q=a&q=b', '/search?q[a]=b', '/search?q=%ED%A0%80']) assert.deepEqual((await other.send('GET', path)).body, []);
});

test('the index follows changes, the trash, restoring and renaming', async (t) => {
  const { save, search, cook, admin, db, dataDir, clock } = await kitchen(t);
  t.mock.method(console, 'log', () => {});
  const first = await save('Mondsuppe', { tags: ['Weltraum'], ingredients: [ingredient('Sternanis')] });
  await cook.send('PUT', `/recipes/${first.id}`, { baseVersion: first.updatedAt, recipe: { ...first, title: 'Sonnenbrei', tags: [], ingredients: [] } });
  for (const query of ['mond', 'weltraum', 'sternanis']) assert.deepEqual(await search(query), []);
  assert.deepEqual(await search('sonne'), ['Sonnenbrei']);

  await cook.send('DELETE', `/recipes/${first.id}`);
  assert.deepEqual(await search('sonne'), []);
  await admin.send('PATCH', `/admin/users/${cook.id}`, { name: 'Schneebesen' });
  await admin.send('POST', `/admin/trash/${first.id}/restore`);
  assert.deepEqual(await search('sonne'), ['Sonnenbrei']);
  assert.deepEqual(await search('schneebesen'), ['Sonnenbrei'], 'renamed while it was in the trash');
  assert.deepEqual(await search('löffel'), []);

  await cook.send('DELETE', `/recipes/${first.id}`);
  clock.time += 31 * DAY;
  startCleanup({ db, dataDir, now: () => clock.time })();
  assert.equal(db.prepare('SELECT count(*) FROM recipe_search').pluck().get(), 0);
});

test('a database with recipes from step 1.3 keeps them and makes them searchable', (t) => {
  const dataDir = tempDir(t);
  const before = tempDir(t);
  for (const name of ['001-accounts.sql', '002-recipes.sql', '003-spoon-units.sql', '004-el-and-tl.sql']) {
    cpSync(path.join(config.migrationsDir, name), path.join(before, name));
  }
  const old = openDatabase(dataDir, before).db;
  const time = '2026-01-01T00:00:00.000Z';
  old.prepare('INSERT INTO users (id, name, name_key, password_hash, created_at) VALUES (?, ?, ?, ?, ?)').run('u', 'Ärmel', 'ärmel', 'x', time);
  old
    .prepare('INSERT INTO recipes (id, title, origin, minutes, base_portions, updated_at, author_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run('r', 'Käsekuchen', '', 60, 4, time, 'u', time);
  old.prepare("INSERT INTO ingredients (id, recipe_id, position, amount, unit, entered_unit, name) VALUES ('i', 'r', 0, 2, 'EL', 'EL', 'Grieß')").run();
  old.prepare("INSERT INTO steps (id, recipe_id, position, text) VALUES ('s', 'r', 0, 'Backen.')").run();
  old.close();

  const { db, applied } = openDatabase(dataDir, config.migrationsDir);
  t.after(() => db.close());
  assert.deepEqual(applied, ['005-images.sql', '006-search-and-favorites.sql', '007-description.sql', '008-mcp.sql', '009-drafts.sql', '010-tidying.sql', '011-illustrations.sql', '012-shopping.sql', '013-recipe-photos.sql', '014-push.sql', '015-shared-shopping.sql', '016-shopping-news.sql']);
  createApp({ db, dataDir, clientDir: tempDir(t), origin: 'https://mundwerk.test', services: testServices({ db, dataDir }) });
  assert.deepEqual(db.prepare('SELECT title, minutes, cover_image_id FROM recipes').all(), [{ title: 'Käsekuchen', minutes: 60, cover_image_id: null }]);
  assert.deepEqual(db.prepare('SELECT text, image_id FROM steps').all(), [{ text: 'Backen.', image_id: null }]);
  for (const query of ['kuchen', 'griess', 'ärmel']) assert.deepEqual(new SearchIndex(db).find(query), ['r'], query);
});

test('everyone has their own list of marked recipes', async (t) => {
  const { save, cook, other, admin } = await kitchen(t);
  const [soup, bread] = [await save('Mondsuppe'), await save('Kraterbrot')];
  assert.equal(soup.isFavorite, false);
  // Also for recipes of other people, and twice does no harm.
  for (const id of [soup.id, soup.id]) assert.equal((await other.send('PUT', `/favorites/${id}`)).status, 204);
  const titles = async (who: Phone) => (await who.send('GET', '/favorites')).body.map((recipe: { title: string }) => recipe.title);
  assert.deepEqual(await titles(other), ['Mondsuppe']);
  assert.equal((await other.send('GET', `/recipes/${soup.id}`)).body.isFavorite, true);
  for (const stranger of [cook, admin]) {
    assert.deepEqual(await titles(stranger), []);
    assert.equal((await stranger.send('GET', `/recipes/${soup.id}`)).body.isFavorite, false);
    assert.equal((await stranger.send('DELETE', `/favorites/${soup.id}`)).status, 204);
  }
  assert.deepEqual(await titles(other), ['Mondsuppe'], 'nobody else can remove it');

  await cook.send('DELETE', `/recipes/${soup.id}`);
  assert.deepEqual(await titles(other), []);
  assert.equal((await other.send('PUT', `/favorites/${soup.id}`)).status, 404);
  await admin.send('POST', `/admin/trash/${soup.id}/restore`);
  assert.deepEqual(await titles(other), ['Mondsuppe']);
  assert.equal((await other.send('DELETE', `/favorites/${soup.id}`)).status, 204);
  assert.deepEqual(await titles(other), []);
  assert.equal((await other.send('PUT', `/favorites/${randomUUID()}`)).status, 404);
  assert.equal(bread.isFavorite, false);
});

test('lists carry the categories, searching and marking need an account', async (t) => {
  const { save, other, phone, addUser, login } = await kitchen(t);
  const { id } = await save('Mondsuppe', { tags: ['Weltraum', 'Asia'] });
  await other.send('PUT', `/favorites/${id}`);
  for (const path of ['/recipes', '/search?q=mond', '/favorites']) {
    assert.deepEqual((await other.send('GET', path)).body[0].tags, ['Asia', 'Weltraum'], path);
  }
  addUser('Neuling', { waiting: true });
  const waiting = phone();
  await login(waiting, 'Neuling');
  for (const [who, status] of [[phone(), 401], [waiting, 403]] as const) {
    for (const [method, path] of [['GET', '/search?q=mond'], ['GET', '/favorites'], ['PUT', `/favorites/${id}`], ['DELETE', `/favorites/${id}`]] as const) {
      assert.equal((await who.send(method, path)).status, status, `${method} ${path}`);
    }
  }
});
