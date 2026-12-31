import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { type TestContext, test } from 'node:test';
import sharp from 'sharp';
import type { RecipeContent } from '../../shared/recipe.ts';
import { createBackup } from '../src/backup.ts';
import { startCleanup } from '../src/cleanup.ts';
import { MAX_IMAGE_TOKENS } from '../src/photo-limits.ts';
import { costOf } from '../src/prices.ts';
import { draftPhotosPath, originalsPath, uploadsPath } from '../src/paths.ts';
import { tempDir } from './helpers.ts';
import { DAY, ORIGIN, type Phone, startApi } from './api-helpers.ts';
import { PAGE, type FakeAnswer, fakeClaude, pageRecipe } from './claude-helpers.ts';

/** Drawn here, no page of a real book. */
const page = (color: string, width = 90, height = 120) => sharp({ create: { width, height, channels: 3, background: color } }).jpeg().toBuffer();
const [red, blue, green] = [await page('red'), await page('blue'), await page('green')];

async function kitchen(t: TestContext, options: { hasKey?: boolean } = {}) {
  t.mock.method(console, 'error', () => {});
  const claude = await fakeClaude(t);
  claude.answer = () => ({ data: pageRecipe() });
  const api = await startApi(t, options.hasKey === false ? {} : { claude: claude.options });
  const [cook, other, admin] = [await api.member('Topflappen'), await api.member('Nudelholz'), await api.member('Teekessel', { isAdmin: true })];
  async function send(who: Pick<Phone, 'cookie'>, id: string, photo: string = randomUUID(), body: Uint8Array | string = red) {
    const response = await fetch(`${api.url}/api/drafts/${id}/photos/${photo}`, {
      method: 'POST',
      headers: { Origin: ORIGIN, Cookie: who.cookie, 'Content-Type': 'application/octet-stream' },
      body: body as BodyInit,
    });
    return { status: response.status, body: await response.json(), photo };
  }
  const look = (who: Pick<Phone, 'cookie'>, path: string) => fetch(`${api.url}/api${path}`, { headers: { Cookie: who.cookie } });
  const begin = (who: Phone, id: string, photos: unknown) => who.send('POST', `/drafts/${id}/photos`, { photos });
  /** Sends all photos and has them read. */
  async function photograph(who: Phone, bodies: Uint8Array[] = [red]) {
    const id = randomUUID();
    const photos: string[] = [];
    for (const body of bodies) photos.push((await send(who, id, undefined, body)).photo);
    assert.equal((await begin(who, id, photos)).status, 202);
    return { id, photos };
  }
  async function until(who: Phone, id: string, status: string) {
    let found;
    for (let tries = 0; tries < 400; tries += 1) {
      found = (await who.send('GET', `/drafts/${id}`)).body;
      if (found.status === status) return found;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    return assert.fail(`The draft never became "${status}", but is ${JSON.stringify(found)}`);
  }
  const put = (who: Phone, id: string, recipe: RecipeContent, more: object = {}) => who.send('PUT', `/recipes/${id}`, { baseVersion: null, recipe, ...more });
  const list = (dir: string) => (fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []);
  const files = () => ({ waiting: list(draftPhotosPath(api.dataDir)), kept: list(originalsPath(api.dataDir)), uploads: list(uploadsPath(api.dataDir)) });
  const nothing = { waiting: [], kept: [], uploads: [] };
  return { ...api, claude, cook, other, admin, send, look, begin, photograph, until, put, files, nothing };
}

/** The main colour, to tell the photos apart. */
async function colorOf(image: Uint8Array): Promise<string> {
  const { channels } = await sharp(image).stats();
  return ['red', 'green', 'blue'][channels.map(({ mean }) => mean).indexOf(Math.max(...channels.map(({ mean }) => mean)))]!;
}

test('photos are read in one call, in the order someone chose', async (t) => {
  const { cook, claude, send, begin, until, db, services, files } = await kitchen(t);
  const id = randomUUID();
  const [a, b, c] = [await send(cook, id, undefined, red), await send(cook, id, undefined, blue), await send(cook, id, undefined, green)];
  assert.deepEqual([a.status, a.body], [201, { id, isSaved: false }]);
  // Not a draft yet, someone is still at it.
  assert.deepEqual((await cook.send('GET', '/drafts')).body, []);
  assert.equal(claude.requests.length, 0);
  assert.equal((await begin(cook, id, [c.photo, a.photo])).status, 202);

  const draft = await until(cook, id, 'ready');
  assert.deepEqual([draft.kind, draft.photos, draft.transcript, draft.result.recipe.title], ['photos', [c.photo, a.photo], PAGE, 'Mondfladen']);
  assert.deepEqual(files().waiting, [a.photo, c.photo].map((photo) => `${photo}.webp`).sort());
  assert.equal(files().waiting.includes(`${b.photo}.webp`), false);
  const [request] = claude.requests;
  assert.equal(claude.requests.length, 1);
  assert.deepEqual(request!.images.map(({ media_type }) => media_type), ['image/webp', 'image/webp']);
  assert.deepEqual(await Promise.all(request!.images.map(({ data }) => colorOf(Buffer.from(data, 'base64')))), ['green', 'red']);
  // Whoever answers late changes nothing any more.
  assert.equal((await begin(cook, id, [b.photo])).status, 202);
  assert.equal((await send(cook, id)).status, 201);
  assert.deepEqual((await until(cook, id, 'ready')).photos, [c.photo, a.photo]);

  assert.deepEqual(db.prepare('SELECT purpose, user_id, status, is_estimate, cost FROM ai_usage').all(), [
    { purpose: 'photo', user_id: cook.id, status: 'ok', is_estimate: 0, cost: costOf('claude-sonnet-5-6', { input: 6000, output: 900 }) },
  ]);
  const { system, max_tokens: maxTokens } = request!;
  const without = { system, content: '', schema: {}, maxTokens };
  const { claude: real } = services.writer;
  assert.equal(real.maxCost({ ...without, images: [red, blue] }) - real.maxCost(without), costOf('claude-sonnet-5-6', { input: 2 * MAX_IMAGE_TOKENS, output: 0 }));
});

test('a photo is turned, made smaller and loses everything but the picture', async (t) => {
  const { cook, claude, photograph, until } = await kitchen(t);
  const large = await sharp({ create: { width: 4000, height: 3000, channels: 3, background: 'red' } })
    .withExif({ IFD0: { Copyright: 'Geheim' }, IFD3: { GPSLatitude: '48/1 0/1 0/1' } })
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer();
  const { id } = await photograph(cook, [large]);
  await until(cook, id, 'ready');
  const { width, height, exif, orientation } = await sharp(Buffer.from(claude.requests[0]!.images[0]!.data, 'base64')).metadata();
  assert.ok(height > width && height <= 2576 && height > 2150, `${width} x ${height}`);
  assert.deepEqual([exif, orientation], [undefined, undefined]);
});

test('nobody else gets to the photos of a draft, admins neither', async (t) => {
  const { cook, other, admin, phone, send, look, begin, photograph, until, files } = await kitchen(t);
  const waiting = randomUUID();
  const { photo } = await send(cook, waiting);
  const { id, photos } = await photograph(cook);
  const before = await until(cook, id, 'ready');
  const kept = files();
  assert.equal((await look(cook, `/drafts/${id}/photos/${photos[0]}`)).headers.get('content-type'), 'image/webp');
  for (const who of [other, admin]) {
    for (const draft of [id, waiting]) {
      assert.equal((await send(who, draft)).status, 404);
      assert.equal((await begin(who, draft, [photo])).status, 404);
      assert.equal((await who.send('POST', `/drafts/${draft}/choice`, { recipe: 'Mondfladen' })).status, 404);
      assert.equal((await who.send('DELETE', `/drafts/${draft}`)).status, 404);
    }
    assert.equal((await look(who, `/drafts/${id}/photos/${photos[0]}`)).status, 404);
    // Neither in a draft of their own.
    const own = randomUUID();
    assert.equal((await send(who, own, photos[0])).status, 404);
    assert.equal((await send(who, own)).status, 201);
    assert.equal((await begin(who, own, [photos[0]])).status, 409);
    assert.equal((await look(who, `/drafts/${own}/photos/${photos[0]}`)).status, 404);
    assert.equal((await who.send('DELETE', `/drafts/${own}`)).status, 204);
  }
  const stranger = phone();
  assert.equal((await send(stranger, id)).status, 401);
  assert.equal((await begin(stranger, id, photos)).status, 401);
  assert.equal((await stranger.send('POST', `/drafts/${id}/choice`, { recipe: 'x' })).status, 401);
  assert.equal((await look(stranger, `/drafts/${id}/photos/${photos[0]}`)).status, 401);
  assert.deepEqual((await cook.send('GET', `/drafts/${id}`)).body, before);
  assert.deepEqual(files(), kept);
});

test('what is no photo is refused, and sending twice changes nothing', async (t) => {
  const { cook, send, begin, files, nothing } = await kitchen(t);
  const id = randomUUID();
  assert.equal((await send(cook, id, undefined, '')).status, 400);
  assert.equal((await send(cook, id, undefined, 'kein Foto')).status, 415);
  assert.equal((await send(cook, id, undefined, red.subarray(0, 300))).status, 415);
  assert.equal((await send(cook, 'keine-id')).status, 400);
  assert.equal((await send(cook, id, 'keine-id')).status, 400);
  assert.equal((await begin(cook, id, [])).status, 404);
  assert.deepEqual(files(), nothing);

  const { photo } = await send(cook, id);
  assert.equal((await send(cook, id, photo)).status, 201);
  assert.deepEqual(files().waiting, [`${photo}.webp`]);
  const more = await Promise.all(Array.from({ length: 5 }, async () => (await send(cook, id)).photo));
  for (const photos of [undefined, [], [photo, photo], [photo, ...more], 'alle']) assert.equal((await begin(cook, id, photos)).status, 400);
  const missing = await begin(cook, id, [photo, randomUUID()]);
  assert.deepEqual([missing.status, missing.body.code], [409, 'photo_missing']);
});

test('several recipes: someone chooses, and the photos are not paid again', async (t) => {
  const { cook, claude, photograph, until } = await kitchen(t);
  const transcript = `${PAGE}\n\nSternsuppe\n1 l Brühe`;
  claude.answer = (_request, count): FakeAnswer => ({
    data: count === 1 ? { pages: [transcript], recipes: ['Mondfladen', 'Sternsuppe'] } : pageRecipe({ title: 'Sternsuppe', ingredients: [{ name: 'Brühe', amount: 1, unit: 'l', quote: '1 l Brühe' }] }),
  });
  const { id } = await photograph(cook);
  const asking = await until(cook, id, 'asking');
  assert.deepEqual([asking.choices, asking.result, asking.error], [['Mondfladen', 'Sternsuppe'], null, null]);
  for (const recipe of [undefined, 'Kuchen', 1]) assert.equal((await cook.send('POST', `/drafts/${id}/choice`, { recipe })).status, 400);
  assert.equal((await cook.send('POST', `/drafts/${id}/choice`, { recipe: 'Sternsuppe' })).status, 200);
  const ready = await until(cook, id, 'ready');
  assert.deepEqual([ready.result.recipe.title, ready.result.recipe.ingredients[0].amount, ready.choices], ['Sternsuppe', 1, []]);
  const [, second] = claude.requests;
  assert.equal(second!.images.length, 0);
  assert.equal(JSON.parse(second!.messages[0]!.content).wanted, 'Sternsuppe');
  // A second tap.
  assert.equal((await cook.send('POST', `/drafts/${id}/choice`, { recipe: 'Mondfladen' })).status, 200);
  assert.equal(claude.requests.length, 2);
});

test('failures keep the photos and can be tried again', async (t) => {
  const { cook, claude, photograph, until, files, dataDir } = await kitchen(t);
  claude.answer = (_request, count) => (count === 1 ? { status: 400 } : count === 2 ? { data: { pages: ['Ein Brief'], recipes: [] } } : { data: pageRecipe() });
  const { id, photos } = await photograph(cook);
  assert.match((await until(cook, id, 'failed')).error, /nicht angenommen/);
  await cook.send('POST', `/drafts/${id}/retry`);
  for (let tries = 0; claude.requests.length < 2 && tries < 400; tries += 1) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.match((await until(cook, id, 'failed')).error, /kein Rezept zu erkennen/);
  assert.equal(files().waiting.length, 1);
  assert.equal((await cook.send('POST', `/drafts/${id}/text`)).status, 409);
  await cook.send('POST', `/drafts/${id}/retry`);
  await until(cook, id, 'ready');

  const lost = await photograph(cook);
  await until(cook, lost.id, 'ready');
  fs.rmSync(`${draftPhotosPath(dataDir)}/${photos[0]}.webp`);
  // Someone could still save, and simply has no original.
  const { result } = (await cook.send('GET', `/drafts/${id}`)).body;
  const saved = await cook.send('PUT', `/recipes/${id}`, { baseVersion: null, recipe: result.recipe, keepOriginal: true });
  assert.deepEqual([saved.status, saved.body.originals], [200, []]);
});

test('without a key the photos wait', async (t) => {
  const { cook, photograph, until, files } = await kitchen(t, { hasKey: false });
  const { id } = await photograph(cook);
  assert.match((await until(cook, id, 'failed')).error, /nicht eingerichtet\. Deine Fotos sind noch da/);
  assert.equal(files().waiting.length, 1);
});

test('saving asks what happens to the original, and does it', async (t) => {
  const { cook, other, admin, phone, look, photograph, until, put, files, nothing, dataDir } = await kitchen(t);
  const { id, photos } = await photograph(cook, [red, blue]);
  const { recipe } = (await until(cook, id, 'ready')).result as { recipe: RecipeContent };

  const undecided = await put(cook, id, recipe);
  assert.deepEqual([undecided.status, undecided.body.code], [400, 'original_undecided']);
  assert.equal((await cook.send('GET', `/recipes/${id}`)).status, 404);
  // A recipe that is refused keeps its photos.
  assert.equal((await put(cook, id, { ...recipe, coverImageId: randomUUID() }, { keepOriginal: true })).status, 400);
  assert.equal(files().waiting.length, 2);
  assert.deepEqual((await cook.send('GET', `/drafts/${id}`)).body.photos, photos);

  const saved = await put(cook, id, recipe, { keepOriginal: true });
  assert.deepEqual([saved.status, saved.body.originals, saved.body.coverImageId], [200, photos, null]);
  assert.deepEqual(files(), { waiting: [], kept: photos.map((photo) => `${photo}.webp`).sort(), uploads: [] });
  assert.deepEqual((await cook.send('GET', '/drafts')).body, []);
  // The answer got lost, the phone sends it again.
  assert.equal((await put(cook, id, recipe, { keepOriginal: true })).status, 200);

  // The backup has what was kept, and nothing of what is still a draft.
  const [draft, backupDir] = [await photograph(cook), tempDir(t)];
  const backup = `${backupDir}/${await createBackup({ dataDir, backupDir, keepDays: 14, now: new Date() })}`;
  assert.deepEqual([fs.readdirSync(backup).sort(), fs.readdirSync(originalsPath(backup)).sort()], [['images', 'mundwerk.db'], files().kept]);
  assert.equal((await cook.send('DELETE', `/drafts/${draft.id}`)).status, 204);

  const address = `/recipes/${id}/originals/${photos[1]}`;
  assert.equal(await colorOf(new Uint8Array(await (await look(other, address)).arrayBuffer())), 'blue');
  assert.equal((await look(phone(), address)).status, 401);
  assert.equal((await look(other, `/recipes/${id}/originals/${randomUUID()}`)).status, 404);
  assert.equal((await phone().send('DELETE', `/recipes/${id}/originals`)).status, 401);
  assert.equal((await other.send('DELETE', `/recipes/${id}/originals`)).status, 403);
  assert.equal(files().kept.length, 2);

  const without = await admin.send('DELETE', `/recipes/${id}/originals`);
  assert.deepEqual([without.status, without.body.originals, without.body.updatedAt], [200, [], saved.body.updatedAt]);
  assert.equal((await look(cook, address)).status, 404);
  assert.deepEqual(files(), nothing);

  const second = await photograph(cook);
  await until(cook, second.id, 'ready');
  assert.deepEqual((await put(cook, second.id, recipe, { keepOriginal: false })).body.originals, []);
  assert.deepEqual(files(), nothing);
});

test('discarded and forgotten photos disappear, kept ones go with their recipe', async (t) => {
  const { cook, clock, db, dataDir, services, photograph, send, until, put, files, nothing } = await kitchen(t);
  const clean = () => startCleanup({ db, dataDir, drafts: services.drafts, originals: services.originals, now: () => clock.time })();
  const { id } = await photograph(cook);
  await until(cook, id, 'ready');
  assert.equal((await cook.send('DELETE', `/drafts/${id}`)).status, 204);
  assert.deepEqual(files(), nothing);

  const kept = await photograph(cook);
  const { recipe } = (await until(cook, kept.id, 'ready')).result;
  await put(cook, kept.id, recipe, { keepOriginal: true });
  await send(cook, randomUUID());
  clean();
  assert.deepEqual([files().waiting.length, files().kept.length], [1, 1]);
  await cook.send('DELETE', `/recipes/${kept.id}`);
  // Files have the real time, the clock of the test is behind.
  clock.time = Date.now() + 31 * DAY;
  clean();
  assert.deepEqual(files(), nothing);
});
