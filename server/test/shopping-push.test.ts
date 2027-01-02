import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { type TestContext, test } from 'node:test';
import { shoppingMessage } from '../src/push.ts';
import { ORIGIN, type Phone, testServices } from './api-helpers.ts';
import { HOUR, MINUTE, start } from './push-helpers.ts';

const SECOND = 1000;
const WISHES = { timers: false, recipes: false, shopping: true };
const add = (text: string, id: string = randomUUID()) => ({ id: randomUUID(), type: 'add', item: { id, text } });
const tick = (key: string, amounts = {}) => ({ id: randomUUID(), type: 'tick', key, amounts });

/** Anna, Ben and Cleo share a list. Ben and Cleo want to hear about it, and Anna too. */
async function household(t: TestContext) {
  const api = await start(t);
  const [anna, ben, cleo] = [await api.subscriber('Anna', WISHES), await api.subscriber('Ben', WISHES), await api.subscriber('Cleo', WISHES)];
  const send = async (who: { device: Phone }, ...changes: object[]) => assert.equal((await who.device.send('POST', '/shopping/changes', { changes })).body.dropped, 0);
  const ask = (from: { device: Phone }, to: { id: string }) => from.device.send('POST', '/shopping/invites', { userId: to.id });
  const firstInvitation = async (who: { device: Phone }) => (await who.device.send('GET', '/shopping')).body.sharing.invitations[0].id as string;
  const join = async (from: typeof anna, to: typeof anna) => {
    await ask(from, to);
    assert.equal((await to.device.send('POST', `/shopping/invites/${await firstInvitation(to)}/accept`)).status, 200);
  };
  await join(anna, ben);
  await join(anna, cleo);
  // Whatever went out for the invitations.
  await api.pass(MINUTE);
  api.service.requests.length = 0;
  const recipe = async (who: { device: Phone }, title: string, ingredients: object[] = [{ amount: 100, unit: 'g', name: 'Nudeln' }]) => {
    const id = randomUUID();
    const content = { title, description: '', minutes: null, basePortions: 4, tags: [], coverImageId: null, ingredients, steps: [] };
    assert.equal((await who.device.send('PUT', `/recipes/${id}`, { baseVersion: null, recipe: content })).status, 200);
    return id;
  };
  const put = (who: { device: Phone }, id: string, portions = 4) => who.device.send('PUT', `/shopping/recipes/${id}`, { portions });
  const bodies = (who: typeof anna) => who.received().map(({ body }) => body);
  return { ...api, anna, ben, cleo, send, ask, join, firstInvitation, recipe, put, bodies };
}

test('the third switch is off for phones from before, and an old app does not change it', async (t) => {
  const { subscriber, service, pass } = await start(t);
  const old = await subscriber('Ada');
  const { device } = old;
  const wishes = async () => (await device.send('GET', '/push')).body.device;
  assert.deepEqual(await wishes(), { timers: true, recipes: true, shopping: false });
  const host = await subscriber('Berta');
  await host.device.send('POST', '/shopping/invites', { userId: old.id });
  await pass(HOUR);
  assert.equal(service.requests.length, 0);

  const { subscription } = old.receiver;
  await device.send('PUT', '/push/device', { subscription, timers: false, recipes: false, shopping: true });
  // What 2.4.0 sends at every start.
  assert.equal((await device.send('PUT', '/push/device', { subscription, timers: false, recipes: false })).status, 200);
  assert.deepEqual(await wishes(), { timers: false, recipes: false, shopping: true });
  for (const shopping of [1, 'ja', null]) assert.equal((await device.send('PUT', '/push/device', { subscription, timers: true, recipes: true, shopping })).status, 400);
  assert.equal((await device.send('PUT', '/push/device', { subscription, timers: false, recipes: false, shopping: false })).status, 400);
});

test('several things come together, two minutes after the last, and never to whoever wrote them down', async (t) => {
  const { anna, ben, cleo, send, recipe, put, pass, bodies } = await household(t);
  const lasagne = await recipe(anna, 'Lasagne');
  await send(anna, add('2 l Milch'));
  await pass(90 * SECOND);
  await send(anna, add('Eier'));
  await put(anna, lasagne);
  await pass(MINUTE);
  // Neither new portions nor ticks put it off.
  await put(anna, lasagne, 6);
  await send(cleo, tick('eigen:nichts'));
  await pass(MINUTE - SECOND);
  assert.deepEqual(bodies(ben), []);
  await pass(SECOND);
  assert.deepEqual(ben.received().map(({ title, body, path }) => [title, body, path]), [['Einkaufsliste', 'Anna hat ergänzt: 2 l Milch, Eier und Lasagne', '/einkauf']]);
  assert.deepEqual(bodies(cleo), bodies(ben));
  assert.deepEqual(bodies(anna), []);

  await send(anna, add('Tee'));
  await send(ben, add('Brot'));
  await pass(2 * MINUTE);
  assert.deepEqual([bodies(anna), bodies(ben).slice(1), bodies(cleo).slice(1)], [['Ben hat ergänzt: Brot'], ['Anna hat ergänzt: Tee'], ['Anna hat ergänzt: Tee. Ben hat ergänzt: Brot']]);
  await pass(HOUR);
  assert.equal(bodies(cleo).length, 2);
});

test('whoever keeps adding does not put it off for more than ten minutes', async (t) => {
  const { anna, ben, send, pass, bodies } = await household(t);
  for (let minute = 0; minute < 10; minute += 1) {
    await send(anna, add(`Ding ${minute}`));
    await pass(MINUTE);
    assert.equal(bodies(ben).length, minute === 9 ? 1 : 0, String(minute));
  }
  assert.equal(bodies(ben)[0], 'Anna hat ergänzt: Ding 0, Ding 1, Ding 2, Ding 3, Ding 4 und 5 weitere');
});

test('what is deleted or ticked meanwhile is left out, and if nothing is left nothing comes', async (t) => {
  const { anna, ben, cleo, send, recipe, put, pass, bodies, service } = await household(t);
  const [milk, bread, tea] = ['milch000', 'brot0000', 'tee00000'];
  const [soup, cake, salad] = [await recipe(anna, 'Suppe'), await recipe(anna, 'Kuchen', [{ amount: 1, unit: 'kg', name: 'Mehl' }]), await recipe(anna, 'Salat', [{ amount: 1, unit: 'Stück', name: 'Gurke' }])];
  await send(anna, add('Milch', milk), add('Brot', bread), add('Tee', tea));
  for (const id of [soup, cake, salad]) await put(anna, id);
  await send(cleo, tick(`eigen:${milk}`), { id: randomUUID(), type: 'remove', itemId: bread }, tick('zutat:nudeln', { g: 100 }));
  await cleo.device.send('DELETE', `/shopping/recipes/${salad}`);
  await pass(2 * MINUTE);
  assert.deepEqual(bodies(ben), ['Anna hat ergänzt: Tee und Kuchen']);

  service.requests.length = 0;
  await send(anna, add('Seife', 'seife000'));
  await send(cleo, tick('eigen:seife000'));
  await pass(2 * MINUTE);
  await send(anna, add('Kerzen'));
  await cleo.device.send('DELETE', '/shopping');
  await pass(HOUR);
  assert.equal(service.requests.length, 0);
});

test('whoever has the list on the screen gets nothing, a closed or an old one does not count', async (t) => {
  const { anna, ben, cleo, send, pass, clock, bodies } = await household(t);
  await send(anna, add('Milch'));
  clock.time += 110 * SECOND;
  await ben.device.send('GET', '/shopping?open=1');
  // Opened the app, but not the list.
  await cleo.device.send('GET', '/shopping');
  await pass(10 * SECOND);
  assert.deepEqual([bodies(ben), bodies(cleo)], [[], ['Anna hat ergänzt: Milch']]);
  await pass(HOUR);
  assert.deepEqual(bodies(ben), []);
  await ben.device.send('GET', '/shopping?open=1');
  await send(anna, add('Brot'));
  await pass(2 * MINUTE);
  assert.deepEqual(bodies(ben), ['Anna hat ergänzt: Brot']);
});

test('putting lists together is no news, and neither is what was there before', async (t) => {
  const { anna, ben, subscriber, send, join, pass, bodies, service } = await household(t);
  const dora = await subscriber('Dora', WISHES);
  await send(dora, add('Mehl'), add('Zucker'));
  await send(anna, add('Milch'));
  await pass(MINUTE);
  await join(ben, dora);
  await pass(MINUTE);
  assert.deepEqual(bodies(dora).slice(1), []);
  assert.deepEqual(bodies(ben), ['Anna hat ergänzt: Milch']);
  service.requests.length = 0;
  // A list of one person has nobody to tell.
  await dora.device.send('POST', '/shopping/leave');
  await send(dora, add('Salz'));
  await pass(HOUR);
  assert.equal(service.requests.length, 0);
});

test('whoever has left hears nothing more, not even what was on its way', async (t) => {
  const { anna, ben, cleo, send, pass, bodies, service } = await household(t);
  t.mock.method(console, 'error', () => {});
  await send(anna, add('Milch'));
  await ben.device.send('POST', '/shopping/leave');
  await pass(2 * MINUTE);
  assert.deepEqual([bodies(ben).length, bodies(cleo).length], [0, 1]);
  await send(anna, add('Brot'));
  service.answer = () => new Response(null, { status: 503 });
  await pass(2 * MINUTE);
  assert.equal(bodies(cleo).length, 2);
  service.answer = () => new Response(null, { status: 201 });
  await cleo.device.send('POST', '/shopping/leave');
  await pass(HOUR);
  assert.equal(bodies(cleo).length, 2);
});

test('an invitation comes at once, and not if it is over by then', async (t) => {
  const { anna, ben, subscriber, ask, firstInvitation, pass, clock, bodies, service } = await household(t);
  t.mock.method(console, 'error', () => {});
  const dora = await subscriber('Dora', WISHES);
  await ask(anna, dora);
  await pass(0);
  assert.deepEqual(dora.received().map(({ title, body, path }) => [title, body, path]), [['Gemeinsam einkaufen', 'Anna möchte mit dir einkaufen.', '/einkauf']]);
  assert.equal(service.requests[0]!.headers.Urgency, 'high');
  await dora.device.send('POST', `/shopping/invites/${await firstInvitation(dora)}/decline`);

  // At ten in the evening it waits like the rest. One is withdrawn during the night.
  clock.time = Date.UTC(2026, 0, 5, 21);
  const emil = await subscriber('Emil', WISHES);
  await ask(anna, dora);
  await ask(ben, emil);
  await pass(HOUR);
  const { invited } = (await anna.device.send('GET', '/shopping')).body.sharing;
  await anna.device.send('DELETE', `/shopping/invites/${invited.find(({ name }: { name: string }) => name === 'Dora').id}`);
  await pass(HOUR);
  assert.deepEqual([bodies(dora).length, bodies(emil).length], [1, 0]);
  clock.time = Date.UTC(2026, 0, 6, 7);
  await pass(0);
  assert.deepEqual([bodies(dora).length, bodies(emil)], [1, ['Ben möchte mit dir einkaufen.']]);

  // Answered while the service was busy.
  await dora.device.send('GET', '/shopping');
  service.answer = () => new Response(null, { status: 503 });
  await ask(anna, dora);
  await pass(0);
  const tries = bodies(dora).length;
  await dora.device.send('POST', `/shopping/invites/${await firstInvitation(dora)}/decline`);
  service.answer = () => new Response(null, { status: 201 });
  await pass(HOUR);
  assert.equal(bodies(dora).length, tries);
});

test('at night the list waits until eight, and then only says what is still to be bought', async (t) => {
  const { anna, ben, cleo, send, pass, clock, bodies } = await household(t);
  clock.time = Date.UTC(2026, 0, 5, 19, 59);
  await send(anna, add('Milch', 'milch000'));
  await pass(2 * MINUTE);
  clock.time = Date.UTC(2026, 0, 6, 2);
  await send(anna, add('Brot'));
  await pass(HOUR);
  await send(cleo, tick('eigen:milch000'));
  clock.time = Date.UTC(2026, 0, 6, 6, 59, 59);
  await pass(0);
  assert.deepEqual(bodies(ben), []);
  await pass(SECOND);
  assert.deepEqual(bodies(ben), ['Anna hat ergänzt: Brot']);
});

test('a restart loses nothing, doubles nothing, and waits for who is looking', async (t) => {
  const { anna, ben, cleo, send, clock, db, dataDir, services, service } = await household(t);
  await send(anna, add('Milch'));
  await services.push.stop();
  clock.time += 5 * MINUTE;
  const received = (who: typeof ben) => service.requests.filter(({ endpoint }) => endpoint === who.receiver.endpoint).length;
  const restart = async () => {
    const again = testServices({ db, dataDir, now: () => clock.time, push: { origin: ORIGIN, post: service.post } });
    again.push.start();
    await again.push.stop();
    return again;
  };
  const again = await restart();
  assert.equal(received(ben), 0);
  // Ben's phone asks again within a few seconds.
  clock.time += 5 * SECOND;
  again.shopping.see({ id: ben.id } as Parameters<typeof again.shopping.see>[0]);
  clock.time += 7 * SECOND;
  again.push.start();
  await again.push.stop();
  assert.deepEqual([received(ben), received(cleo)], [0, 1]);
  clock.time += MINUTE;
  await restart();
  assert.deepEqual([received(ben), received(cleo)], [0, 1]);
});

test('the longest message still fits', () => {
  const long = (count: number, length: number) => Array.from({ length: count }, () => 'ß'.repeat(length));
  const [one, four] = [1, 4].map((people) => shoppingMessage({ entries: Array.from({ length: people }, () => ({ author: 'ß'.repeat(40), texts: long(250, 120) })) }, `einkauf-${randomUUID()}`));
  for (const message of [one, four]) assert.ok(Buffer.byteLength(JSON.stringify(message)) < 3000, String(Buffer.byteLength(JSON.stringify(message))));
  assert.match(four!.body, /und 248 weitere/);
});
