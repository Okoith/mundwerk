import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { type TestContext, test } from 'node:test';
import type { ShoppingState } from '../../shared/shopping.ts';
import { DAY, type Phone, startApi } from './api-helpers.ts';

const note = (title: string, ingredients: object[] = [{ amount: 500, unit: 'g', name: 'Mehl' }]) => ({ title, description: '', minutes: null, basePortions: 4, tags: [], coverImageId: null, ingredients, steps: [] });

async function market(t: TestContext) {
  const api = await startApi(t);
  const [cook, other] = [await api.member('Topflappen'), await api.member('Nudelholz')];
  async function save(title: string, ingredients?: object[], who: Phone = cook, id: string = randomUUID(), baseVersion: string | null = null) {
    api.clock.time += 1000;
    const { status, body } = await who.send('PUT', `/recipes/${id}`, { baseVersion, recipe: note(title, ingredients) });
    assert.equal(status, 200, JSON.stringify(body));
    return body as { id: string; updatedAt: string };
  }
  const put = (id: string, portions: unknown = 4, who: Phone = cook) => who.send('PUT', `/shopping/recipes/${id}`, { portions });
  const list = async (who: Phone = cook): Promise<ShoppingState> => (await who.send('GET', '/shopping')).body;
  const send = (changes: unknown, who: Phone = cook) => who.send('POST', '/shopping/changes', { changes });
  const add = (text: string, itemId: string = randomUUID(), id: string = randomUUID()) => ({ id, type: 'add', item: { id: itemId, text } });
  const tick = (key: string, amounts = {}, id: string = randomUUID()) => ({ id, type: 'tick', key, amounts });
  return { ...api, cook, other, save, put, list, send, add, tick };
}

test('a recipe is on the list once, with the portions chosen last and as it is now', async (t) => {
  const { save, put, list } = await market(t);
  const soup = await save('Mondsuppe');
  assert.deepEqual((await put(soup.id, 2)).body.recipes.map(({ title, portions }: { title: string; portions: number }) => [title, portions]), [['Mondsuppe', 2]]);
  await put(soup.id, 6);
  await save('Mondsuppe extra', [{ amount: 1, unit: 'kg', name: 'Mehl' }], undefined, soup.id, soup.updatedAt);
  const { recipes } = await list();
  assert.equal(recipes.length, 1);
  assert.deepEqual([recipes[0]!.title, recipes[0]!.portions, recipes[0]!.basePortions, recipes[0]!.ingredients], ['Mondsuppe extra', 6, 4, [{ amount: 1, unit: 'kg', name: 'Mehl' }]]);
  for (const portions of [0, 1.5, 100_000, '4', null]) assert.equal((await put(soup.id, portions)).status, 400, String(portions));
  assert.equal((await put(randomUUID())).status, 404);
});

test('a recipe in the trash disappears from every list and does not come back by itself', async (t) => {
  const { cook, other, member, save, put, list } = await market(t);
  const soup = await save('Mondsuppe');
  await put(soup.id);
  await put(soup.id, 2, other);
  await cook.send('DELETE', `/recipes/${soup.id}`);
  assert.deepEqual([(await list()).recipes, (await list(other)).recipes], [[], []]);
  assert.equal((await put(soup.id)).status, 404);
  const admin = await member('Teekessel', { isAdmin: true });
  await admin.send('POST', `/admin/trash/${soup.id}/restore`);
  assert.deepEqual((await list()).recipes, []);
});

test('everyone has a list of their own that nobody else can read or change', async (t) => {
  const { cook, other, phone, save, put, list, send, add, tick } = await market(t);
  const soup = await save('Mondsuppe');
  await put(soup.id);
  const milk = add('2 l Milch');
  await send([milk, tick('zutat:mehl', { g: 500 }), tick(`eigen:${milk.item.id}`)]);
  const before = await list();
  assert.deepEqual([before.recipes.length, before.items.length, Object.keys(before.ticks).length], [1, 1, 2]);

  // With a foreign account, and with everything it could guess.
  assert.deepEqual(await list(other), { recipes: [], items: [], ticks: {} });
  await other.send('DELETE', `/shopping/recipes/${soup.id}`);
  await other.send('DELETE', '/shopping');
  await put(soup.id, 9, other);
  await send([{ id: randomUUID(), type: 'remove', itemId: milk.item.id }, { id: randomUUID(), type: 'untick', key: 'zutat:mehl' }, add('Gift', milk.item.id), { ...tick('zutat:mehl', { g: 1 }) }], other);
  assert.deepEqual(await list(cook), before);

  const stranger = phone();
  for (const [method, path] of [['GET', '/shopping'], ['DELETE', '/shopping'], ['PUT', `/shopping/recipes/${soup.id}`], ['DELETE', `/shopping/recipes/${soup.id}`], ['POST', '/shopping/changes']] as const) {
    assert.equal((await stranger.send(method, path, method === 'POST' ? { changes: [] } : undefined)).status, 401, `${method} ${path}`);
    if (method !== 'GET') assert.equal((await cook.send(method, path, undefined, { Origin: 'https://evil.test' })).status, 403, `${method} ${path}`);
  }
  assert.deepEqual(await list(cook), before);
});

test('sending twice is the same as sending once, whatever happened in between', async (t) => {
  const { list, send, add, tick } = await market(t);
  const milk = add('Milch');
  const key = `eigen:${milk.item.id}`;
  const first = [milk, tick(key)];
  await send(first);
  // The answer got lost. Meanwhile the other phone opened the line again.
  await send([{ id: randomUUID(), type: 'untick', key }]);
  await send(first);
  assert.deepEqual((await list()).ticks, {});
  // And then it deleted the entry.
  await send([{ id: randomUUID(), type: 'remove', itemId: milk.item.id }]);
  await send(first);
  assert.deepEqual((await list()).items, []);
});

test('for each line the change that arrives last counts, and no other line is touched', async (t) => {
  const { list, send, add, tick } = await market(t);
  const [milk, bread, soap] = [add('Milch'), add('Brot'), add('Seife')];
  await send([milk, bread, soap]);
  const key = (entry: { item: { id: string } }) => `eigen:${entry.item.id}`;
  // Phone A in the shop without a network, phone B at home.
  await send([tick(key(bread)), { id: randomUUID(), type: 'remove', itemId: soap.item.id }, add('Butter')]);
  await send([tick(key(milk)), { id: randomUUID(), type: 'untick', key: key(bread) }, add('Eier')]);
  const state = await list();
  assert.deepEqual(state.items.map(({ text }) => text), ['Milch', 'Brot', 'Butter', 'Eier']);
  assert.deepEqual(Object.keys(state.ticks), [key(milk)]);
});

test('ticks are forgotten together with their line', async (t) => {
  const { cook, save, put, list, send, tick } = await market(t);
  const [soup, cake] = [await save('Mondsuppe'), await save('Mondkuchen', [{ amount: 100, unit: 'g', name: 'Mehl' }, { amount: 1, unit: 'g', name: 'Mondstaub' }])];
  await put(soup.id);
  await put(cake.id);
  await send([tick('zutat:mehl', { g: 600 }), tick('zutat:mondstaub', { g: 1 }), tick('zutat:nie-gehabt')]);
  assert.deepEqual(Object.keys((await list()).ticks), ['zutat:mehl', 'zutat:mondstaub']);
  await cook.send('DELETE', `/shopping/recipes/${cake.id}`);
  assert.deepEqual(Object.keys((await list()).ticks), ['zutat:mehl']);
  // Next week it is needed again.
  await put(cake.id);
  assert.deepEqual(Object.keys((await list()).ticks), ['zutat:mehl']);
});

test('"Liste leeren" removes everything', async (t) => {
  const { cook, save, put, list, send, add, tick } = await market(t);
  await put((await save('Mondsuppe')).id);
  await send([add('Milch'), tick('zutat:mehl', { g: 500 })]);
  assert.equal((await cook.send('DELETE', '/shopping')).status, 200);
  assert.deepEqual(await list(), { recipes: [], items: [], ticks: {} });
});

test('what makes no sense or is too much is left out, the rest is kept', async (t) => {
  const { list, send, add, tick } = await market(t);
  const bad = [null, 'x', {}, { id: 'kurz', type: 'untick', key: 'a' }, add(''), add('x'.repeat(81)), add('Milch', '../x'), { ...tick('a'), amounts: { Tasse: 1 } }, { ...tick('a'), amounts: { g: '1' } }, tick('x'.repeat(300)), { id: randomUUID(), type: 'drop' }];
  const reply = await send([...bad, add('  Brot \n und Butter ')]);
  assert.deepEqual([reply.status, reply.body.dropped, reply.body.state.items.map(({ text }: { text: string }) => text)], [200, bad.length, ['Brot und Butter']]);
  for (const changes of [undefined, {}, Array(101).fill(add('Milch'))]) assert.equal((await send(changes)).status, 400);
  for (let round = 0; round < 2; round += 1) assert.equal((await send(Array.from({ length: 99 }, (_, index) => add(`Eintrag ${round} ${index}`)))).body.dropped, 0);
  assert.equal((await send(Array.from({ length: 5 }, () => add('Zu viel')))).body.dropped, 4);
  assert.equal((await list()).items.length, 200);
});

test('remembers what has arrived for a while, not for ever', async (t) => {
  const { db, services, clock, send, add } = await market(t);
  await send([add('Milch')]);
  clock.time += 61 * DAY;
  services.shopping.cleanUp();
  assert.equal(db.prepare('SELECT count(*) FROM shopping_changes').pluck().get(), 0);
});
