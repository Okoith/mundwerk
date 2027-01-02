import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { type TestContext, test } from 'node:test';
import { promisify } from 'node:util';
import sharp from 'sharp';
import type { AiUsage, PaintingState } from '../../shared/usage.ts';
import { config } from '../src/config.ts';
import { openDatabase } from '../src/db.ts';
import { DAY, ORIGIN, type Phone, startApi, testServices } from './api-helpers.ts';
import { type FakeAnswer, fakeClaude, heardRecipe } from './claude-helpers.ts';
import { tempDir } from './helpers.ts';
import { ANSWERS } from './picture-answers.ts';
import { readScene } from '../src/picture-scene.ts';

const pizza = ANSWERS['Pizza Margherita']!;
const HOUR = 60 * 60 * 1000;
/** 6000 tokens in and 900 out at 2 and 10 dollars per million. */
const COST = 0.021;

const note = (title: string, changes = {}) => ({
  title,
  description: '',
  minutes: null,
  basePortions: 4,
  tags: [],
  coverImageId: null,
  ingredients: [{ amount: 500, unit: 'g', name: 'Mondkartoffeln' }],
  steps: [{ text: 'Kochen.', imageId: null, ingredients: [] }],
  ...changes,
});

async function kitchen(t: TestContext, options: { patience?: number } = { patience: 5 }) {
  const log = t.mock.method(console, 'error', () => {});
  const claude = await fakeClaude(t);
  claude.answer = () => ({ data: pizza });
  const api = await startApi(t, { claude: claude.options, ...options });
  const [cook, other, admin] = [await api.member('Topflappen'), await api.member('Nudelholz'), await api.member('Teekessel', { isAdmin: true })];

  async function save(title: string, changes = {}, who: Phone = cook, id: string = randomUUID(), baseVersion: string | null = null) {
    // The newest recipe is painted first, so they must not be of the same moment.
    api.clock.time += 1000;
    const reply = await who.send('PUT', `/recipes/${id}`, { baseVersion, recipe: note(title, changes) });
    assert.equal(reply.status, 200, JSON.stringify(reply.body));
    return reply.body;
  }
  const get = async (id: string, who: Phone = cook) => (await who.send('GET', `/recipes/${id}`)).body;
  const switchTo = async (isOn: boolean): Promise<PaintingState> => (await admin.send('PATCH', '/admin/illustrations', { isOn })).body;
  const state = async (): Promise<PaintingState> => (await admin.send('GET', '/admin/illustrations')).body;
  async function until(isDone: () => boolean | Promise<boolean>, what = 'it') {
    for (let tries = 0; tries < 1500; tries += 1) {
      if (await isDone()) return;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.fail(`${what} never happened`);
  }
  const row = (id: string) => api.db.prepare('SELECT * FROM illustrations WHERE recipe_id = ?').get(id) as Record<string, any> | undefined;
  const settled = (id: string) => until(() => !['waiting', 'painting'].includes(row(id)?.status ?? 'waiting'), 'painting');
  const quiet = () => new Promise((resolve) => setTimeout(resolve, 60));
  const calls = () => api.db.prepare('SELECT user_id AS userId, purpose, status, error FROM ai_usage ORDER BY rowid').all() as Record<string, unknown>[];
  async function photo(who: Phone = cook): Promise<string> {
    const body = await sharp({ create: { width: 40, height: 30, channels: 3, background: 'red' } }).jpeg().toBuffer();
    const reply = await fetch(`${api.url}/api/images`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: who.cookie, 'Content-Type': 'image/jpeg' }, body: new Uint8Array(body) });
    return ((await reply.json()) as { id: string }).id;
  }
  return { ...api, claude, cook, other, admin, save, get, switchTo, state, until, row, settled, quiet, calls, photo, log };
}

test('nothing is painted until an admin switches it on, then the newest recipe comes first', async (t) => {
  const { claude, save, get, switchTo, state, settled, quiet, calls, dataDir } = await kitchen(t);
  const [first, second, third] = [await save('Mondsuppe'), await save('Sternenbrei'), await save('Kometenkuchen')];
  await quiet();
  assert.deepEqual([claude.requests.length, third.isPainting, third.illustrationId], [0, false, null]);
  assert.deepEqual(await state(), { isOn: false, problem: null, waiting: 0, painted: 0, failed: 0, reason: null });

  assert.equal((await switchTo(true)).waiting, 3);
  await settled(first.id);
  assert.deepEqual(claude.requests.map(({ messages }) => JSON.parse(messages[0]!.content).title), ['Kometenkuchen', 'Sternenbrei', 'Mondsuppe']);
  const painted = await get(second.id);
  assert.match(painted.illustrationId, /^[\w-]{36}$/);
  // Whoever is editing it right now can still save it.
  assert.deepEqual([painted.updatedAt, painted.isPainting, painted.coverImageId], [second.updatedAt, false, null]);
  assert.deepEqual(calls().map(({ userId, purpose, status }) => [userId, purpose, status]), Array(3).fill([null, 'illustration', 'ok']));

  // Only WebP is kept, in both sizes.
  const files = fs.readdirSync(path.join(dataDir, 'images'), { recursive: true }).map(String).filter((name) => name.includes('.'));
  assert.equal(files.length, 6);
  assert.ok(files.every((name) => name.endsWith('.webp')));
  assert.deepEqual(fs.readdirSync(path.join(dataDir, 'uploads')), []);

  // A new one gets its picture right after it was saved, and says so at once.
  const fourth = await save('Milchstraßenbrot');
  assert.equal(fourth.isPainting, true);
  await settled(fourth.id);
  // Changes trigger nothing.
  await save('Milchstraßenbrot mit Käse', {}, undefined, fourth.id, (await get(fourth.id)).updatedAt);
  await quiet();
  assert.equal(claude.requests.length, 4);
});

test('only admins see and turn the switch', async (t) => {
  const { cook, admin, phone } = await kitchen(t);
  for (const [method, body] of [['GET', undefined], ['PATCH', { isOn: true }]] as const) {
    assert.equal((await cook.send(method, '/admin/illustrations', body)).status, 403);
    assert.equal((await phone().send(method, '/admin/illustrations', body)).status, 401);
  }
  assert.equal((await admin.send('PATCH', '/admin/illustrations', { isOn: 'ja' })).status, 400);
});

test('painting anew and removing is for the creator and admins, also while the switch is off', async (t) => {
  const { claude, cook, other, admin, phone, save, get, switchTo, settled, quiet, row } = await kitchen(t);
  const { id } = await save('Mondsuppe');
  // Never had one, and nobody asked for the switch.
  assert.equal((await cook.send('POST', `/recipes/${id}/illustration`)).status, 409);
  await switchTo(true);
  await settled(id);
  await switchTo(false);
  const { illustrationId: old, illustration } = await get(id);
  assert.deepEqual(illustration, { canPaint: true, error: null });
  assert.equal((await get(id, other)).illustration, null);

  for (const method of ['POST', 'DELETE']) {
    assert.equal((await other.send(method, `/recipes/${id}/illustration`)).status, 403);
    assert.equal((await phone().send(method, `/recipes/${id}/illustration`)).status, 401);
    assert.equal((await cook.send(method, `/recipes/${randomUUID()}/illustration`)).status, 404);
  }
  assert.equal((await get(id)).illustrationId, old);

  // The old picture stays until the new one is there.
  let go = () => {};
  claude.answer = () => ({ data: ANSWERS.Lasagne, until: new Promise<void>((resolve) => (go = resolve)) });
  const during = await admin.send('POST', `/recipes/${id}/illustration`);
  assert.deepEqual([during.status, during.body.isPainting, during.body.illustrationId], [202, true, old]);
  // Tapped twice.
  await admin.send('POST', `/recipes/${id}/illustration`);
  await quiet();
  go();
  await settled(id);
  const after = await get(id);
  assert.notEqual(after.illustrationId, old);
  assert.equal(claude.requests.length, 2);

  const removed = await cook.send('DELETE', `/recipes/${id}/illustration`);
  assert.deepEqual([removed.status, removed.body.illustrationId, removed.body.illustration.canPaint], [200, null, true]);
  await switchTo(true);
  await quiet();
  assert.deepEqual([row(id)!.status, claude.requests.length], ['removed', 2]);
  // Changed my mind.
  claude.answer = () => ({ data: pizza });
  await cook.send('POST', `/recipes/${id}/illustration`);
  await settled(id);
  assert.ok((await get(id)).illustrationId);
});

test('removing it while it is being painted wins', async (t) => {
  const { claude, cook, save, get, switchTo, until, quiet, row } = await kitchen(t);
  claude.answer = () => ({ data: pizza, until: new Promise(() => {}) });
  await switchTo(true);
  const { id } = await save('Mondsuppe');
  await until(() => claude.requests.length === 1);
  await cook.send('DELETE', `/recipes/${id}/illustration`);
  await quiet();
  assert.deepEqual([row(id)!.status, (await get(id)).illustrationId], ['removed', null]);
});

test('a photo of its own wins, and the painted picture is there again without it', async (t) => {
  const { claude, cook, save, get, switchTo, settled, quiet, photo } = await kitchen(t);
  await switchTo(true);
  const withPhoto = await save('Fotosuppe', { coverImageId: await photo() });
  const { id } = await save('Mondsuppe');
  await settled(id);
  const { illustrationId, updatedAt } = await get(id);
  const covered = await save('Mondsuppe', { coverImageId: await photo() }, undefined, id, updatedAt);
  assert.equal((await cook.send('POST', `/recipes/${id}/illustration`)).status, 409);
  const bare = await save('Mondsuppe', {}, undefined, id, covered.updatedAt);
  assert.equal(bare.illustrationId, illustrationId);
  await quiet();
  assert.equal(claude.requests.length, 1);

  // This one never had a painted one, so it is its turn now.
  const without = await save('Fotosuppe', {}, undefined, withPhoto.id, withPhoto.updatedAt);
  assert.equal(without.isPainting, true);
  await settled(without.id);
  assert.equal(claude.requests.length, 2);
});

test('a painted picture cannot be passed off as a photo', async (t) => {
  const { cook, save, get, switchTo, settled } = await kitchen(t);
  await switchTo(true);
  const { id } = await save('Mondsuppe');
  await settled(id);
  const { illustrationId } = await get(id);
  assert.equal((await cook.send('PUT', `/recipes/${randomUUID()}`, { baseVersion: null, recipe: note('Trick', { coverImageId: illustrationId }) })).status, 400);
});

test('tried a second time after an error, then never again on its own', async (t) => {
  const { claude, cook, save, get, switchTo, settled, until, quiet, row, calls, clock } = await kitchen(t);
  claude.answer = () => ({ data: { ...pizza, layers: [] } });
  await switchTo(true);
  const { id } = await save('Mondsuppe');
  await until(() => row(id)?.status === 'failed' && row(id)?.attempts === 2);
  clock.time += DAY;
  await switchTo(true);
  await quiet();
  assert.equal(claude.requests.length, 2);
  // Paid, but of no use.
  assert.deepEqual(calls().map(({ status, error }) => [status, error]), Array(2).fill(['failed', 'picture_unusable']));
  assert.match((await get(id)).illustration.error, /kein Bild malen/);

  // By hand it goes on, but only once.
  await cook.send('POST', `/recipes/${id}/illustration`);
  await settled(id);
  await quiet();
  assert.deepEqual([row(id)!.status, claude.requests.length], ['failed', 3]);
  claude.answer = () => ({ data: pizza });
  await cook.send('POST', `/recipes/${id}/illustration`);
  await settled(id);
  assert.equal(row(id)!.status, 'ready');
});

test('without a matching block the plate stays, without a second call', async (t) => {
  const { claude, save, get, switchTo, settled, quiet } = await kitchen(t);
  claude.answer = () => ({ data: { ...pizza, fits: false } });
  await switchTo(true);
  const { id } = await save('Mondsuppe');
  await settled(id);
  await quiet();
  const recipe = await get(id);
  assert.deepEqual([claude.requests.length, recipe.illustrationId, recipe.isPainting], [1, null, false]);
  assert.match(recipe.illustration.error, /passenden Formen/);
});

test('painting on its own stops at three quarters of the month, everyone else does not', async (t) => {
  const { claude, cook, admin, save, get, switchTo, state, settled, until, row, calls, clock, db } = await kitchen(t);
  await switchTo(true);
  const { id } = await save('Mondsuppe');
  await settled(id);
  // 6 of 8 dollars.
  db.prepare("UPDATE ai_usage SET cost = 5990000 WHERE purpose = 'illustration'").run();
  const { id: next } = await save('Sternenbrei');
  await until(async () => (await state()).reason !== null, 'the break');
  assert.match((await state()).reason!, /Drei Viertel/);
  // Shows the plate and promises nothing.
  assert.deepEqual([(await get(next)).isPainting, row(next)], [false, undefined]);
  assert.equal(calls().length, 1);

  // By hand it still works, and "Aufräumen" too.
  await cook.send('POST', `/recipes/${id}/illustration`);
  await settled(id);
  assert.equal(row(id)!.status, 'ready');
  assert.equal(calls().at(-1)!.userId, cook.id);

  // In the next month it goes on without anyone doing anything.
  clock.time = Date.UTC(2026, 1, 2);
  await save('Kometenkuchen');
  await until(async () => (await get(next)).illustrationId !== null, 'the next month');
  const usage: AiUsage = (await admin.send('GET', '/admin/ai-usage')).body;
  assert.deepEqual(usage.months[0]!.people.map(({ name, isPainted, calls: count }) => [name, isPainted, count]), [[null, true, 2]]);
  assert.deepEqual(usage.months[1]!.people.map(({ name, isPainted }) => [name, isPainted]), [[null, true], ['Topflappen', false]]);
  assert.ok(Math.abs(usage.months[0]!.cost - 2 * COST) < 1e-9);
  assert.equal(claude.requests.length, 4);
});

test('only painting anew counts for the calls of a day', async (t) => {
  const { cook, admin, save, switchTo, settled, row, get } = await kitchen(t);
  await admin.send('PATCH', '/admin/ai-usage', { dayLimit: 1 });
  await switchTo(true);
  const recipes = [await save('Mondsuppe'), await save('Sternenbrei')];
  for (const { id } of recipes) await settled(id);
  assert.ok(recipes.every(({ id }) => row(id)!.status === 'ready'));
  await cook.send('POST', `/recipes/${recipes[0]!.id}/illustration`);
  await settled(recipes[0]!.id);
  assert.equal(row(recipes[0]!.id)!.status, 'ready');
  const { illustrationId } = await get(recipes[1]!.id);
  await cook.send('POST', `/recipes/${recipes[1]!.id}/illustration`);
  await settled(recipes[1]!.id);
  // Says why, and the old one is still there.
  const refused = await get(recipes[1]!.id);
  assert.equal(refused.illustrationId, illustrationId);
  assert.match(refused.illustration.error, /Morgen/);
});

test('trouble that has nothing to do with the recipe uses up no attempt', async (t) => {
  const { claude, save, get, switchTo, state, until, row, clock, settled } = await kitchen(t);
  const trouble: FakeAnswer = { status: 401, type: 'authentication_error' };
  claude.answer = () => trouble;
  await switchTo(true);
  const { id } = await save('Mondsuppe');
  await until(async () => (await state()).reason !== null, 'the break');
  assert.deepEqual([row(id), (await get(id)).isPainting], [undefined, false]);
  const before = claude.requests.length;
  await save('Sternenbrei');
  assert.equal(claude.requests.length, before);
  // An hour later.
  claude.answer = () => ({ data: pizza });
  clock.time += HOUR + 1;
  await save('Kometenkuchen');
  await settled(id);
  assert.equal(row(id)!.status, 'ready');
});

test('recordings and "Aufräumen" go first', async (t) => {
  const { url, claude, cook, save, switchTo, until, settled, quiet } = await kitchen(t);
  let go = () => {};
  claude.answer = ({ system }) => (system.includes('Bausteine') ? { data: pizza } : { data: heardRecipe(), until: new Promise<void>((resolve) => (go = resolve)) });
  const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(500, 7)]);
  const draft = randomUUID();
  await fetch(`${url}/api/drafts/${draft}`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: cook.cookie, 'Content-Type': 'application/octet-stream' }, body: webm });
  await until(() => claude.requests.length === 1);
  await switchTo(true);
  const { id } = await save('Mondsuppe');
  await quiet();
  assert.equal(claude.requests.length, 1);
  go();
  await settled(id);
  assert.equal(claude.requests.length, 2);
});

test('recipes in the trash get no picture, restored ones do', async (t) => {
  const { claude, cook, admin, save, switchTo, settled, quiet } = await kitchen(t);
  const { id } = await save('Mondsuppe');
  await cook.send('DELETE', `/recipes/${id}`);
  await switchTo(true);
  await quiet();
  assert.equal(claude.requests.length, 0);
  assert.ok((await admin.send('POST', `/admin/trash/${id}/restore`)).status < 300);
  await settled(id);
  assert.equal(claude.requests.length, 1);
});

test('switching it off leaves the rest as it was', async (t) => {
  const { claude, save, get, switchTo, until, quiet, row } = await kitchen(t);
  let go = () => {};
  claude.answer = () => ({ data: pizza, until: new Promise<void>((resolve) => (go = resolve)) });
  await switchTo(true);
  const [first, second] = [await save('Mondsuppe'), await save('Sternenbrei')];
  await until(() => claude.requests.length === 1);
  await switchTo(false);
  go();
  await until(async () => (await get(first.id)).illustrationId !== null);
  await quiet();
  assert.deepEqual([claude.requests.length, row(second.id), (await get(second.id)).isPainting], [1, undefined, false]);
});

test('after a restart it goes on, and what was paid is not paid again', async (t) => {
  const { claude, save, switchTo, until, row, get, db, dataDir, services, clock } = await kitchen(t);
  await switchTo(true);
  const { id } = await save('Mondsuppe');
  await until(() => row(id)?.status === 'ready');
  // As if the power had failed after the answer and before the drawing.
  await services.stop();
  const scene = row(id)!.scene;
  db.prepare("UPDATE recipes SET illustration_id = NULL").run();
  db.prepare("UPDATE illustrations SET status = 'painting', attempts = 1").run();
  const again = testServices({ db, dataDir, now: () => clock.time, claude: claude.options });
  again.start();
  await until(() => row(id)?.status === 'ready');
  assert.deepEqual([claude.requests.length, row(id)!.scene, row(id)!.attempts], [1, scene, 2]);
  assert.ok((await get(id)).illustrationId);

  // Failed twice in a row in the middle of it: that would go on for ever.
  await again.stop();
  db.prepare("UPDATE recipes SET illustration_id = NULL").run();
  db.prepare("UPDATE illustrations SET status = 'painting', attempts = 2").run();
  const third = testServices({ db, dataDir, now: () => clock.time, claude: claude.options });
  third.start();
  await until(() => row(id)?.status === 'failed');
  await third.stop();
  assert.equal(claude.requests.length, 1);
});

test('without a key the switch explains itself', async (t) => {
  const api = await startApi(t);
  const admin = await api.member('Teekessel', { isAdmin: true });
  assert.match((await admin.send('GET', '/admin/illustrations')).body.problem, /ANTHROPIC_API_KEY/);
  assert.equal((await admin.send('PATCH', '/admin/illustrations', { isOn: true })).status, 409);
});

test('a database from 1.7.0 keeps every recipe and every entry of the ledger', (t) => {
  const [dataDir, oldMigrations] = [tempDir(t), tempDir(t)];
  for (const name of fs.readdirSync(config.migrationsDir)) if (name < '011') fs.copyFileSync(path.join(config.migrationsDir, name), path.join(oldMigrations, name));
  const old = openDatabase(dataDir, oldMigrations);
  assert.equal(old.applied.at(-1)!.slice(0, 3), '010');
  const now = '2026-12-30T12:00:00.000Z';
  const author = 'u1';
  old.db.prepare("INSERT INTO users (id, name, name_key, password_hash, created_at) VALUES (?, 'Topflappen', 'topflappen', 'x', ?)").run(author, now);
  const insert = old.db.prepare('INSERT INTO recipes (id, title, description, minutes, base_portions, cover_image_id, author_id, created_at, updated_at) VALUES (?, ?, ?, ?, 4, NULL, ?, ?, ?)');
  for (const [index, title] of ['Mondsuppe', 'Sternenbrei', 'Kometenkuchen'].entries()) insert.run(`r${index}`, title, `Text ${index}`, index || null, author, now, now);
  const ledger = old.db.prepare(
    `INSERT INTO ai_usage (id, user_id, purpose, model, status, error, input_tokens, output_tokens, cost, is_estimate, milliseconds, day, created_at)
     VALUES (?, ?, ?, 'claude-sonnet-5-6', ?, ?, ?, ?, ?, ?, ?, '2026-12-30', ?)`,
  );
  // In an order that no index gives by chance.
  ledger.run('z', author, 'recording', 'ok', null, 6000, 900, 21000, 0, 8000, now);
  ledger.run('a', null, 'trial', 'failed', 'tidy_refused', null, null, 5000, 1, null, now);
  ledger.run('m', author, 'tidy', 'running', null, null, null, 90000, 1, null, now);
  const dump = (db: typeof old.db) => ({
    recipes: db.prepare('SELECT id, title, description, minutes, base_portions, cover_image_id, author_id, created_at, updated_at, deleted_at FROM recipes ORDER BY id').all(),
    ledger: db.prepare('SELECT rowid, * FROM ai_usage ORDER BY rowid').all(),
  });
  const before = dump(old.db);
  assert.equal(before.ledger.length, 3);
  old.db.close();

  const { db } = openDatabase(dataDir, config.migrationsDir);
  t.after(() => db.close());
  assert.deepEqual(dump(db), before);
  assert.deepEqual(db.prepare('SELECT count(*) FROM recipes WHERE illustration_id IS NOT NULL').pluck().get(), 0);
  db.prepare("INSERT INTO ai_usage (id, purpose, model, status, cost, is_estimate, day, created_at) VALUES ('n', 'illustration', 'x', 'ok', 1, 0, '2026-12-31', ?)").run(now);
  assert.throws(() => db.prepare("INSERT INTO ai_usage (id, user_id, purpose, model, status, cost, is_estimate, day, created_at) VALUES ('o', 'niemand', 'tidy', 'x', 'ok', 1, 0, '2026-12-31', ?)").run(now), /FOREIGN KEY/);
});

/** As Claude answers since 2.1.1. */
const { ground: _, ...withoutGround } = pizza;
const choice = { ...withoutGround, grounds: { first: { pattern: 'cloth', tone: 'blue' }, second: { pattern: 'wood', tone: 'green' }, third: { pattern: 'cloth', tone: 'beige' } } };

test('the ground is chosen by the id of the recipe and kept with the answer', async (t) => {
  const { claude, save, switchTo, settled, row } = await kitchen(t);
  claude.answer = () => ({ data: choice });
  await switchTo(true);
  for (const title of ['Mondsuppe', 'Sternenbrei', 'Kometenkuchen']) {
    const { id } = await save(title);
    await settled(id);
    assert.equal(row(id)!.status, 'ready');
    const kept = JSON.parse(row(id)!.scene);
    assert.deepEqual([kept.ground, kept.grounds], [readScene(choice, id)!.ground, undefined]);
  }
});

test('the trial keeps all answers completely, also one that is of no use', async (t) => {
  const claude = await fakeClaude(t);
  const useless = { ...choice, cutlery: 'chopsticks' };
  claude.answer = (_, count) => (count === 2 ? { data: useless } : count === 3 ? { data: { ...choice, fits: false } } : { data: choice });
  const dataDir = tempDir(t);
  const env = { ...process.env, DATA_DIR: dataDir, ANTHROPIC_API_KEY: 'sk-test', ANTHROPIC_MODEL: 'claude-sonnet-5-6', ANTHROPIC_BASE_URL: claude.options.baseURL };
  // It reports what did not work out.
  const { code, stdout } = await promisify(execFile)(process.execPath, [path.join(import.meta.dirname, '../src/probe-pictures.ts')], { env }).then(() => assert.fail('no error'), (error) => error);
  assert.equal(code, 1, stdout);
  const kept = fs.readFileSync(path.join(dataDir, 'bilder-probe.json'), 'utf8');
  assert.ok(!kept.includes('sk-test'));
  const { dishes } = JSON.parse(kept);
  assert.deepEqual(dishes.map(({ answer }: any) => answer), [choice, useless, { ...choice, fits: false }, ...Array(7).fill(choice)]);
  assert.deepEqual(dishes.map(({ error }: any) => error).slice(0, 4), [undefined, 'picture_unusable', 'picture_no_blocks', undefined]);
  assert.deepEqual([dishes[8].name, dishes[8].ground, dishes[8].cost], ['Pizza Margherita', readScene(choice, 'Pizza Margherita')!.ground, COST]);
  assert.ok(fs.existsSync(path.join(dataDir, 'bilder-probe.png')));
});
