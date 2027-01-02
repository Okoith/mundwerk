import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { type Person, createShop, makeList } from '../../shared/shopping.ts';
import { readIngredients } from '../src/config.ts';
import { DAY, type Phone } from './api-helpers.ts';
import { market } from './shopping-helpers.ts';

type Market = Awaited<ReturnType<typeof market>>;
const texts = ({ items }: { items: { text: string }[] }) => items.map(({ text }) => text);
const flour = (amount: number | null, unit = 'g') => [{ amount, unit, name: 'Mehl' }];
const invite = (from: Phone, to: { id: string }) => from.send('POST', '/shopping/invites', { userId: to.id });
const accept = (who: Phone, id: string) => who.send('POST', `/shopping/invites/${id}/accept`);
const firstInvitation = async ({ state }: Market, who: Phone) => (await state(who)).sharing.invitations[0]!;
/** Whatever is in the tables of the lists, so that "nothing changed" means everything. */
const everything = ({ db }: Market) =>
  JSON.stringify(['lists', 'members', 'invites', 'recipes', 'items', 'ticks'].map((table) => db.prepare(`SELECT * FROM shopping_${table}`).all()));

test('asking changes nothing, and says only who asks and who is there', async (t) => {
  const shop = await market(t);
  const { cook, other, member, state, list, send, add, share } = shop;
  const third = await member('Kochlöffel');
  await send([add('Geheimes Geschenk')]);
  await share(cook, third);
  await send([add('Milch')], other);
  const before = await list(other);

  const people = (await cook.send('GET', '/shopping/people')).body as Person[];
  assert.deepEqual(people, [{ id: other.id, name: 'Nudelholz' }]);
  const reply = await invite(cook, other);
  assert.deepEqual(reply.body.sharing.invited.map(({ name }: Person) => name), ['Nudelholz']);
  assert.deepEqual((await cook.send('GET', '/shopping/people')).body, []);
  assert.deepEqual((await state(third)).sharing.invited.map(({ name }) => name), ['Nudelholz']);

  const asked = await state(other);
  assert.deepEqual(asked.sharing, { members: [], invited: [], invitations: [{ id: asked.sharing.invitations[0]!.id, from: 'Topflappen', members: ['Kochlöffel'] }] });
  assert.deepEqual(await list(other), before);
  assert.equal(JSON.stringify(asked).includes('Geschenk'), false);

  assert.equal((await other.send('POST', `/shopping/invites/${asked.sharing.invitations[0]!.id}/decline`)).status, 200);
  assert.deepEqual([(await state(other)).sharing.invitations, (await state()).sharing.invited], [[], []]);
  assert.deepEqual(await list(other), before);
});

test('only active accounts can be asked, and nobody twice', async (t) => {
  const shop = await market(t);
  const { cook, other, member, addUser, users, share } = shop;
  const [waiting, locked] = [addUser('Waage', { waiting: true }), addUser('Zange')];
  users.setActive(locked.id, false);
  assert.deepEqual(((await cook.send('GET', '/shopping/people')).body as Person[]).map(({ name }) => name), ['Nudelholz', 'Waage']);
  assert.equal((await invite(cook, waiting)).status, 200);
  for (const [userId, status] of [[locked.id, 404], [randomUUID(), 404], [undefined, 404], [{}, 404], [cook.id, 400]] as const) {
    assert.equal((await cook.send('POST', '/shopping/invites', { userId })).status, status, String(userId));
  }
  // Both taps at the same time.
  const replies = await Promise.all([invite(cook, other), invite(cook, other)]);
  assert.deepEqual(replies.map(({ status }) => status).sort(), [200, 409]);
  await other.send('POST', `/shopping/invites/${(await firstInvitation(shop, other)).id}/decline`);
  await share(cook, other);
  const third = await member('Kochlöffel');
  assert.match((await invite(cook, other)).body.error, /schon dabei/);
  // By two people on the same list.
  assert.equal((await invite(cook, third)).status, 200);
  assert.match((await invite(other, third)).body.error, /schon eingeladen/);
});

test('a stranger gets to no list and no invitation, also with an id', async (t) => {
  const shop = await market(t);
  const { cook, other, member, phone, state, list, send, add, tick, share } = shop;
  const [guest, stranger] = [await member('Kochlöffel'), await member('Zange')];
  const milk = add('Milch');
  await send([milk]);
  await share(cook, other);
  await invite(cook, guest);
  const { id } = await firstInvitation(shop, guest);
  const before = [await state(), await state(guest)];
  for (const [method, path] of [['DELETE', `/shopping/invites/${id}`], ['POST', `/shopping/invites/${id}/accept`], ['POST', `/shopping/invites/${id}/decline`], ['POST', `/shopping/invites/${randomUUID()}/accept`]] as const) {
    const { status, body } = await stranger.send(method, path);
    assert.equal(status, 404, path);
    assert.equal(JSON.stringify(body).includes('Topflappen'), false);
  }
  // The one who was asked cannot withdraw it, and the one who asked cannot answer it.
  assert.equal((await guest.send('DELETE', `/shopping/invites/${id}`)).status, 404);
  assert.equal((await accept(cook, id)).status, 404);
  // Being asked gives no access yet.
  for (const who of [guest, stranger]) {
    await send([{ id: randomUUID(), type: 'remove', itemId: milk.item.id }, tick(`eigen:${milk.item.id}`)], who);
    await who.send('DELETE', '/shopping');
    await who.send('POST', '/shopping/leave');
    assert.deepEqual(await list(who), { recipes: [], items: [], ticks: {} });
  }
  assert.deepEqual([await state(), await state(guest)], before);

  const nobody = phone();
  for (const [method, path] of [['GET', '/shopping/people'], ['POST', '/shopping/invites'], ['DELETE', `/shopping/invites/${id}`], ['POST', `/shopping/invites/${id}/accept`], ['POST', `/shopping/invites/${id}/decline`], ['POST', '/shopping/leave']] as const) {
    assert.equal((await nobody.send(method, path)).status, 401, path);
    if (method !== 'GET') assert.equal((await guest.send(method, path, undefined, { Origin: 'https://evil.test' })).status, 403, path);
  }
  assert.deepEqual([await state(), await state(guest)], before);
});

test('an invitation ends when it is withdrawn, after 14 days, and when the one who asked has left or is locked', async (t) => {
  const shop = await market(t);
  const { cook, other, member, clock, users, services, db, state, share } = shop;
  const guest = await member('Kochlöffel');
  const attempt = async (end: () => unknown, from: Phone = cook) => {
    assert.equal((await invite(from, guest)).status, 200);
    const { id } = await firstInvitation(shop, guest);
    await end();
    assert.deepEqual((await state(guest)).sharing.invitations, []);
    const before = everything(shop);
    const { status, body } = await accept(guest, id);
    assert.deepEqual([status, /gilt nicht mehr/.test(body.error)], [404, true]);
    assert.equal(everything(shop), before);
  };
  await share(cook, other);
  // By somebody else on the list.
  await attempt(async () => assert.equal((await other.send('DELETE', `/shopping/invites/${(await state(other)).sharing.invited[0]!.id}`)).status, 200));
  await attempt(() => (clock.time += 14 * DAY));
  // The old one is still in the table and must not be in the way.
  await attempt(async () => {
    const { id } = (await state()).sharing.invited[0]!;
    await cook.send('DELETE', `/shopping/invites/${id}`);
    assert.equal((await cook.send('DELETE', `/shopping/invites/${id}`)).status, 404);
  });
  await attempt(() => cook.send('POST', '/shopping/leave'));
  assert.deepEqual((await state(other)).sharing.invited, []);
  await attempt(() => users.setActive(other.id, false), other);
  await invite(cook, guest);
  clock.time += 15 * DAY;
  services.shopping.cleanUp();
  assert.equal(db.prepare('SELECT count(*) FROM shopping_invites').pluck().get(), 0);
});

test('two lists become one: the larger portions, all entries, and the ticks that are still enough', async (t) => {
  const shop = await market(t);
  const { cook, other, save, put, state, list, send, add, tick, share } = shop;
  const line = (amount: number | null, name: string, unit = 'g') => ({ amount, unit, name });
  const both = await save('Mondsuppe', [line(100, 'Hirse'), line(1, 'Lauch', 'Stück')]);
  const mine = await save('Sternsuppe', [line(500, 'Mehl'), line(200, 'Zucker'), line(300, 'Reis'), line(null, 'Salz')]);
  const theirs = await save('Sonnensuppe', [line(250, 'Mehl'), line(100, 'Zucker'), line(5, 'Salz'), line(50, 'Nudeln')]);
  await put(both.id, 2);
  await put(mine.id);
  await put(both.id, 8, other);
  await put(theirs.id, 4, other);
  const [milk, bread, theirMilk, theirBread] = [add('Milch'), add('Brot'), add('Milch'), add('Brot')];
  // Flour: both. Sugar: only mine, and not enough for two. Rice: only I need it. Salt: "etwas" is not 5 g.
  await send([milk, bread, tick('zutat:mehl', { g: 500 }), tick('zutat:zucker', { g: 200 }), tick('zutat:reis', { g: 300 }), tick('zutat:salz', {}), tick(`eigen:${bread.item.id}`)]);
  await send([theirMilk, theirBread, tick('zutat:mehl', { g: 250 }), tick('zutat:nudeln', { g: 50 }), tick('zutat:hirse', { g: 200 })], other);
  await share(cook, other);

  const merged = await state();
  assert.deepEqual(await list(other), await list(cook));
  assert.deepEqual(merged.recipes.map(({ title, portions }) => [title, portions]).sort(), [['Mondsuppe', 8], ['Sonnensuppe', 4], ['Sternsuppe', 4]]);
  assert.deepEqual(texts(merged), ['Milch', 'Brot', 'Milch', 'Brot']);
  assert.deepEqual(merged.ticks['zutat:mehl'], { g: 750 });
  const done = makeList(merged, createShop(readIngredients())).filter(({ isDone }) => isDone);
  assert.deepEqual(done.map(({ key }) => key).sort(), [`eigen:${bread.item.id}`, 'zutat:hirse', 'zutat:mehl', 'zutat:nudeln', 'zutat:reis']);
  // Who it was is said to the others only.
  assert.deepEqual(merged.tickedBy, { 'zutat:nudeln': 'Nudelholz', 'zutat:hirse': 'Nudelholz' });
  assert.deepEqual(Object.values((await state(other)).tickedBy), Array(5).fill('Topflappen'));
  assert.deepEqual([merged.sharing.members, (await state(other)).sharing.members], [['Nudelholz'], ['Topflappen']]);
});

test('what both have bought stays done, whatever the rounding says', async (t) => {
  const { cook, other, save, put, state, send, tick, share } = await market(t);
  // At twice the portions 11.1 g become 22 on each list, and 44.4 g become 45 on the common one.
  const [a, b] = [await save('A', flour(11.1)), await save('B', flour(11.1))];
  await put(a.id, 8);
  await put(b.id, 8, other);
  await send([tick('zutat:mehl', { g: 20 })]);
  await send([tick('zutat:mehl', { g: 20 })], other);
  await share(cook, other);
  assert.deepEqual((await state()).ticks, { 'zutat:mehl': { g: 45 } });
});

test('a tick from when less was needed does not hide one that is enough', async (t) => {
  const { cook, other, save, put, state, send, tick, share } = await market(t);
  const soup = await save('Mondsuppe', flour(500));
  await put(soup.id, 8);
  await put(soup.id, 8, other);
  await send([tick('zutat:mehl', { g: 500 })]);
  await send([tick('zutat:mehl', { g: 1000 })], other);
  await share(cook, other);
  const { ticks, tickedBy } = await state();
  assert.deepEqual([ticks, tickedBy], [{ 'zutat:mehl': { g: 1000 } }, { 'zutat:mehl': 'Nudelholz' }]);
});

test('too much for one list: nothing is put together, and the app says what is too much', async (t) => {
  const shop = await market(t);
  const { cook, other, save, put, send, add } = shop;
  const ids: string[] = [];
  for (let count = 0; count < 51; count += 1) ids.push((await save(`Suppe ${count}`)).id);
  for (const id of ids.slice(0, 30)) await put(id);
  for (const id of ids.slice(29)) await put(id, 4, other);
  const many = (count: number) => Array.from({ length: count }, (_, index) => add(`Eintrag ${index}`));
  await send(many(100));
  await send(many(100), other);
  await send([add('Einer zu viel')], other);
  await invite(cook, other);
  const { id } = await firstInvitation(shop, other);
  const before = everything(shop);
  const refused = await accept(other, id);
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /51 Rezepte, höchstens 50 passen, und 201 eigene Einträge, höchstens 200 passen/);
  assert.equal(everything(shop), before);
  // Exactly full is fine, and the invitation is still good.
  await other.send('DELETE', `/shopping/recipes/${ids[50]}`);
  const [last] = (await shop.state(other)).items.slice(-1);
  await send([{ id: randomUUID(), type: 'remove', itemId: last!.id }], other);
  const merged = await accept(other, id);
  assert.deepEqual([merged.status, merged.body.recipes.length, merged.body.items.length], [200, 50, 200]);
});

test('five people at most, also when two say yes at the same moment', async (t) => {
  const shop = await market(t);
  const { cook, other, member, state, share } = shop;
  const more = [];
  for (const name of ['Dora', 'Emil', 'Frida', 'Gustav']) more.push(await member(name));
  await share(cook, other);
  await share(cook, more[0]!);
  await share(other, more[1]!);
  for (const person of more.slice(2)) await invite(cook, person);
  const ids = await Promise.all(more.slice(2).map(async (person) => (await firstInvitation(shop, person)).id));
  const replies = await Promise.all(more.slice(2).map((person, index) => accept(person, ids[index]!)));
  assert.deepEqual(replies.map(({ status }) => status).sort(), [200, 409]);
  assert.match(replies.find(({ status }) => status === 409)!.body.error, /schon 5 Personen/);
  assert.equal((await state()).sharing.members.length, 4);
  const late = await member('Heidi');
  assert.match((await invite(cook, late)).body.error, /schon zu 5/);
});

test('whoever shares already has to stop there first', async (t) => {
  const shop = await market(t);
  const { cook, other, member, send, add, state, share } = shop;
  const [a, b] = [await member('Dora'), await member('Emil')];
  await share(cook, other);
  await share(a, b);
  await send([add('Milch')]);
  await invite(a, other);
  const { id } = await firstInvitation(shop, other);
  const before = everything(shop);
  const { status, body } = await accept(other, id);
  assert.equal(status, 409);
  assert.match(body.error, /Du teilst schon eine Liste mit Topflappen/);
  assert.equal(everything(shop), before);
  await other.send('POST', '/shopping/leave');
  assert.equal((await accept(other, id)).status, 200);
  assert.deepEqual([(await state(other)).sharing.members.toSorted(), texts(await state(other)), (await state()).sharing.members], [['Dora', 'Emil'], ['Milch'], []]);
});

test('both ask each other and both say yes at once', async (t) => {
  const shop = await market(t);
  const { cook, other, member, send, add, state, db } = shop;
  const guest = await member('Dora');
  await send([add('Milch')]);
  await send([add('Brot')], other);
  await invite(cook, other);
  await invite(other, cook);
  // Somebody else this person has asked is not forgotten.
  await invite(other, guest);
  const ids = [(await firstInvitation(shop, other)).id, (await firstInvitation(shop, cook)).id] as const;
  const replies = await Promise.all([accept(other, ids[0]), accept(cook, ids[1]), accept(other, ids[0])]);
  assert.deepEqual(replies.map(({ status }) => status).sort(), [200, 404, 404]);
  for (const who of [cook, other]) {
    const { items, sharing } = await state(who);
    assert.deepEqual([items.length, sharing.members.length, sharing.invitations.length, sharing.invited.map(({ name }) => name)], [2, 1, 0, ['Dora']]);
  }
  assert.equal(db.prepare('SELECT count(*) FROM shopping_lists').pluck().get(), 2);
  assert.equal((await accept(guest, (await firstInvitation(shop, guest)).id)).status, 200);
  assert.deepEqual((await state(guest)).sharing.members.toSorted(), ['Nudelholz', 'Topflappen']);
});

test('everybody may do everything on a common list', async (t) => {
  const { cook, other, save, put, state, send, add, tick, share } = await market(t);
  const soup = await save('Mondsuppe');
  const milk = add('Milch');
  await put(soup.id);
  await send([milk]);
  await share(cook, other);
  await put(soup.id, 6, other);
  await send([tick(`eigen:${milk.item.id}`), add('Brot')], other);
  const shared = await state();
  assert.deepEqual([shared.recipes[0]!.portions, texts(shared), shared.tickedBy], [6, ['Milch', 'Brot'], { [`eigen:${milk.item.id}`]: 'Nudelholz' }]);
  // For each line the change that arrives last.
  await send([{ id: randomUUID(), type: 'untick', key: `eigen:${milk.item.id}` }]);
  await send([tick('zutat:mehl', { g: 750 })]);
  assert.deepEqual((await state(other)).tickedBy, { 'zutat:mehl': 'Topflappen' });
  // Emptied while the other phone has no network: what it did to lines that are gone is over, what is new stays.
  await cook.send('DELETE', '/shopping');
  const { body } = await send([tick(`eigen:${milk.item.id}`), tick('zutat:mehl', { g: 750 }), add('Seife')], other);
  assert.equal(body.dropped, 0);
  assert.deepEqual([texts(await state()), (await state()).ticks, (await state()).recipes], [['Seife'], {}, []]);
});

test('whoever leaves takes a copy along and has no access any more', async (t) => {
  const shop = await market(t);
  const { cook, other, member, save, put, state, list, send, add, tick, share } = shop;
  const third = await member('Dora');
  const soup = await save('Mondsuppe');
  const [milk, bread] = [add('Milch'), add('Brot')];
  await put(soup.id);
  await send([milk, bread, tick('zutat:mehl', { g: 500 }), tick(`eigen:${milk.item.id}`)]);
  await share(cook, other);
  await share(cook, third);
  const before = await list();
  // Twice at once has the same effect as once.
  const replies = await Promise.all([other.send('POST', '/shopping/leave'), other.send('POST', '/shopping/leave')]);
  assert.deepEqual(replies.map(({ status }) => status), [200, 200]);
  assert.deepEqual([await list(), await list(other), await list(third)], [before, before, before]);
  assert.deepEqual([(await state()).sharing.members, (await state(other)).sharing.members], [['Dora'], []]);

  // Two changes were still waiting on the phone. They find their lines in the copy.
  await send([{ id: randomUUID(), type: 'remove', itemId: milk.item.id }, tick(`eigen:${bread.item.id}`), add('Seife')], other);
  assert.deepEqual(texts(await list(other)), ['Brot', 'Seife']);
  assert.equal(Object.hasOwn((await list(other)).ticks, `eigen:${bread.item.id}`), true);
  await other.send('DELETE', `/shopping/recipes/${soup.id}`);
  await other.send('DELETE', '/shopping');
  assert.deepEqual(await list(), before);
  await send([add('Überraschung für Nudelholz')]);
  assert.equal(JSON.stringify(await state(other)).includes('Überraschung'), false);

  // Only one is left: an ordinary list again.
  await third.send('POST', '/shopping/leave');
  assert.deepEqual((await state()).sharing, { members: [], invited: [], invitations: [] });
  assert.equal((await list()).items.length, 3);
});

test('everybody leaves at the same moment, and everybody has everything', async (t) => {
  const { cook, other, member, list, state, send, add, share, db } = await market(t);
  const third = await member('Dora');
  await share(cook, other);
  await share(other, third);
  await send([add('Milch')]);
  await Promise.all([cook, other, third].map((who) => who.send('POST', '/shopping/leave')));
  for (const who of [cook, other, third]) assert.deepEqual([texts(await list(who)), (await state(who)).sharing.members], [['Milch'], []]);
  assert.deepEqual(db.prepare('SELECT count(*) FROM shopping_lists').pluck().get(), 3);
});

test('coming back later does not double what both still have from the common time', async (t) => {
  const { cook, other, list, send, add, tick, share } = await market(t);
  const milk = add('Milch');
  await send([milk, add('Brot')]);
  await share(cook, other);
  await other.send('POST', '/shopping/leave');
  await send([tick(`eigen:${milk.item.id}`), add('Milch')], other);
  await share(cook, other);
  const merged = await list();
  assert.deepEqual(texts(merged), ['Milch', 'Brot', 'Milch']);
  assert.deepEqual(Object.keys(merged.ticks), [`eigen:${milk.item.id}`]);
});

test('what a phone did before joining arrives on the common list', async (t) => {
  const { cook, other, list, send, add, tick, share } = await market(t);
  const [milk, soap] = [add('Milch'), add('Seife')];
  await send([milk], other);
  await share(cook, other);
  // The answer to the first got lost, and the rest was done without a network before saying yes on the other phone.
  await send([milk, soap, tick(`eigen:${milk.item.id}`)], other);
  assert.deepEqual([texts(await list(cook)), Object.keys((await list(cook)).ticks)], [['Milch', 'Seife'], [`eigen:${milk.item.id}`]]);
});

test('a locked account leaves the list, and its invitations are over', async (t) => {
  const shop = await market(t);
  const { cook, other, member, login, state, list, send, add, share } = shop;
  const chief = await member('Chefin', { isAdmin: true });
  const [guest, host] = [await member('Dora'), await member('Emil')];
  await send([add('Milch')]);
  await share(cook, other);
  await invite(other, guest);
  await invite(host, other);
  assert.equal((await chief.send('PATCH', `/admin/users/${other.id}`, { active: false })).status, 200);
  assert.deepEqual([(await state()).sharing, (await state(guest)).sharing.invitations, (await state(host)).sharing.invited], [{ members: [], invited: [], invitations: [] }, [], []]);
  assert.equal((await other.send('GET', '/shopping')).status, 401);
  await send([add('Brot')]);
  await chief.send('PATCH', `/admin/users/${other.id}`, { active: true });
  await login(other.device, 'Nudelholz');
  assert.deepEqual([texts(await list(other.device)), (await state(other.device)).sharing.members], [['Milch'], []]);
});

test('without a change the answer is empty, and every change that can be seen ends that', async (t) => {
  const shop = await market(t);
  const { cook, other, member, users, save, put, send, add, share } = shop;
  const guest = await member('Dora');
  const soup = await save('Mondsuppe');
  await share(cook, other);
  const ask = (version: string) => cook.send('GET', `/shopping?version=${version}`);
  let { version } = (await cook.send('GET', '/shopping')).body as { version: string };
  const milk = add('Milch');
  const changes: [string, () => unknown][] = [
    ['a recipe', () => put(soup.id, 4, other)],
    ['its portions', () => put(soup.id, 5, other)],
    ['its ingredients', () => save('Mondsuppe', flour(900), cook, soup.id, soup.updatedAt)],
    ['an entry', () => send([milk], other)],
    ['a tick', () => send([{ id: randomUUID(), type: 'tick', key: `eigen:${milk.item.id}`, amounts: {} }], other)],
    ['somebody asked', () => invite(other, guest)],
    ['an invitation', () => invite(guest, cook)],
    ['a name', () => users.rename(other.id, 'Teigrolle')],
    ['somebody leaving', () => other.send('POST', '/shopping/leave')],
  ];
  for (const [what, change] of changes) {
    const same = await ask(version);
    assert.deepEqual([same.status, same.body], [204, undefined], what);
    await change();
    const { status, body } = await ask(version);
    assert.equal(status, 200, what);
    assert.notEqual(body.version, version, what);
    ({ version } = body);
  }
  // Another person does not get anything out of knowing a version.
  assert.equal((await guest.send('GET', `/shopping?version=${version}`)).body.items.length, 0);
});
