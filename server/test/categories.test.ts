import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { type TestContext, test } from 'node:test';
import type { Category } from '../../shared/recipe.ts';
import { startApi } from './api-helpers.ts';

async function shelf(t: TestContext) {
  const api = await startApi(t);
  const cook = await api.member('Kochlöffel');
  const admin = await api.member('Topfdeckel', { isAdmin: true });
  async function add(title: string, ...tags: string[]) {
    const id = randomUUID();
    const recipe = { title, description: '', minutes: null, basePortions: 4, tags, coverImageId: null, ingredients: [], steps: [] };
    assert.equal((await cook.send('PUT', `/recipes/${id}`, { baseVersion: null, recipe })).status, 200);
    api.clock.time += 1000;
    return id;
  }
  const categories = async (): Promise<Category[]> => (await admin.send('GET', '/admin/categories')).body;
  const idOf = async (name: string) => (await categories()).find((category) => category.name === name)!.id;
  const counts = async () => (await categories()).map(({ name, recipes, trashed }) => [name, recipes, trashed]);
  const found = async (query: string) => (await cook.send('GET', `/search?q=${encodeURIComponent(query)}`)).body.map(({ title }: { title: string }) => title);
  /** Everything about the recipes except their categories. */
  const rest = () => ['recipes', 'ingredients', 'steps'].map((table) => api.db.prepare(`SELECT * FROM ${table} ORDER BY id`).all());
  return { ...api, cook, admin, add, categories, counts, idOf, found, rest };
}

test('all categories with the number of their recipes, the trash apart', async (t) => {
  const { cook, add, counts } = await shelf(t);
  await add('Mondkuchen', 'Kuchen', 'Schnell');
  await add('Sternkuchen', 'Kuchen');
  await cook.send('DELETE', `/recipes/${await add('Wolkenbrei', 'Kuchen', 'Brei')}`);
  assert.deepEqual(await counts(), [['Brei', 0, 1], ['Kuchen', 2, 1], ['Schnell', 1, 0]]);
});

test('a new name counts everywhere, in the search and in the trash too', async (t) => {
  const { cook, admin, add, counts, idOf, found, rest } = await shelf(t);
  const id = await add('Mondteig', 'Kuchen');
  const trashed = await add('Sternteig', 'Kuchen');
  await cook.send('DELETE', `/recipes/${trashed}`);
  const before = rest();
  const reply = await admin.send('PATCH', `/admin/categories/${await idOf('Kuchen')}`, { name: '  Süßes   Gebäck ' });
  assert.equal(reply.status, 200);
  assert.deepEqual(await counts(), [['Süßes Gebäck', 1, 1]]);
  assert.deepEqual(rest(), before);
  assert.deepEqual([await found('Gebäck'), await found('Kuchen')], [['Mondteig'], []]);
  await admin.send('POST', `/admin/trash/${trashed}/restore`);
  assert.deepEqual(await found('Gebäck'), ['Sternteig', 'Mondteig']);
  // Only the spelling, that is no conflict with itself.
  assert.equal((await admin.send('PATCH', `/admin/categories/${await idOf('Süßes Gebäck')}`, { name: 'süßes gebäck' })).status, 200);
  assert.deepEqual((await cook.send('GET', `/recipes/${id}`)).body.tags, ['süßes gebäck']);
});

test('an editor that was open meanwhile can still save', async (t) => {
  const { cook, admin, add, idOf } = await shelf(t);
  const id = await add('Mondteig', 'Kuchen');
  const { updatedAt } = (await cook.send('GET', `/recipes/${id}`)).body;
  await admin.send('PATCH', `/admin/categories/${await idOf('Kuchen')}`, { name: 'Gebäck' });
  const recipe = { title: 'Mondteig zwei', description: '', minutes: null, basePortions: 4, tags: ['Gebäck'], coverImageId: null, ingredients: [], steps: [] };
  assert.equal((await cook.send('PUT', `/recipes/${id}`, { baseVersion: updatedAt, recipe })).status, 200);
});

test('a taken name is not simply merged', async (t) => {
  const { admin, add, idOf, counts } = await shelf(t);
  await add('Mondteig', 'Kuchen');
  await add('Sternteig', 'Gebäck');
  const reply = await admin.send('PATCH', `/admin/categories/${await idOf('Kuchen')}`, { name: 'GEBÄCK' });
  assert.deepEqual([reply.status, reply.body.code], [409, 'category_exists']);
  for (const name of ['', '   ', 'x'.repeat(25), 7, undefined]) {
    assert.equal((await admin.send('PATCH', `/admin/categories/${await idOf('Kuchen')}`, { name })).status, 400);
  }
  assert.deepEqual(await counts(), [['Gebäck', 1, 0], ['Kuchen', 1, 0]]);
});

test('merging gives no recipe a category twice', async (t) => {
  const { cook, admin, add, idOf, counts, found, rest } = await shelf(t);
  const both = await add('Mondteig', 'Kuchen', 'Gebäck');
  await add('Sternteig', 'Kuchen');
  await cook.send('DELETE', `/recipes/${await add('Wolkenteig', 'Kuchen')}`);
  await add('Sonnenteig', 'Gebäck');
  const before = rest();
  const reply = await admin.send('POST', `/admin/categories/${await idOf('Kuchen')}/merge`, { into: await idOf('Gebäck') });
  assert.equal(reply.status, 200);
  assert.deepEqual(await counts(), [['Gebäck', 3, 1]]);
  assert.deepEqual((await cook.send('GET', `/recipes/${both}`)).body.tags, ['Gebäck']);
  assert.deepEqual([await found('Kuchen'), (await found('Gebäck')).length], [[], 3]);
  assert.deepEqual(rest(), before);
  for (const into of [await idOf('Gebäck'), 'gibt-es-nicht', undefined]) {
    assert.ok((await admin.send('POST', `/admin/categories/${await idOf('Gebäck')}/merge`, { into })).status >= 400);
  }
  assert.deepEqual(await counts(), [['Gebäck', 3, 1]]);
});

test('a removed category leaves the recipes as they were', async (t) => {
  const { cook, admin, add, idOf, counts, found, rest } = await shelf(t);
  const id = await add('Mondteig', 'Kuchen', 'Schnell');
  const before = rest();
  const gone = await idOf('Kuchen');
  assert.equal((await admin.send('DELETE', `/admin/categories/${gone}`)).status, 200);
  assert.deepEqual(await counts(), [['Schnell', 1, 0]]);
  assert.deepEqual((await cook.send('GET', `/recipes/${id}`)).body.tags, ['Schnell']);
  assert.deepEqual([await found('Kuchen'), rest()], [[], before]);
  assert.equal((await admin.send('DELETE', `/admin/categories/${gone}`)).status, 404);
});

test('only admins may do any of it', async (t) => {
  const { cook, phone, add, idOf, counts } = await shelf(t);
  await add('Mondteig', 'Kuchen');
  await add('Sternteig', 'Gebäck');
  const [id, into] = [await idOf('Kuchen'), await idOf('Gebäck')];
  const calls = [
    ['GET', '', undefined],
    ['PATCH', `/${id}`, { name: 'Meins' }],
    ['POST', `/${id}/merge`, { into }],
    ['DELETE', `/${id}`, undefined],
  ] as const;
  for (const [method, address, body] of calls) {
    assert.equal((await cook.send(method, `/admin/categories${address}`, body)).status, 403, method);
    assert.equal((await phone().send(method, `/admin/categories${address}`, body)).status, 401, method);
  }
  assert.deepEqual(await counts(), [['Gebäck', 1, 0], ['Kuchen', 1, 0]]);
});
