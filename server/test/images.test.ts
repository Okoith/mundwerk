import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { type TestContext, test } from 'node:test';
import sharp from 'sharp';
import { MAX_PHOTO_SIZE } from '../../shared/recipe.ts';
import { startCleanup } from '../src/cleanup.ts';
import { imagesPath, uploadsPath } from '../src/paths.ts';
import { DAY, ORIGIN, type Phone, startApi } from './api-helpers.ts';

/** Left half red, right half blue. */
const picture = (width = 400, height = 200) =>
  sharp({ create: { width, height, channels: 3, background: 'red' } }).composite([
    { input: { create: { width: width / 2, height, channels: 3, background: 'blue' } }, left: width / 2, top: 0 },
  ]);
const jpeg = await picture().jpeg().toBuffer();

async function studio(t: TestContext) {
  const api = await startApi(t);
  const [cook, other, admin] = [
    await api.member('Topflappen'),
    await api.member('Nudelholz'),
    await api.member('Teekessel', { isAdmin: true }),
  ];
  async function upload(who: Pick<Phone, 'cookie'>, body: Uint8Array | string = jpeg, headers = {}) {
    const response = await fetch(`${api.url}/api/images`, {
      method: 'POST',
      headers: { Origin: ORIGIN, Cookie: who.cookie, 'Content-Type': 'application/octet-stream', ...headers },
      body: body as BodyInit,
    });
    return { status: response.status, body: await response.json() };
  }
  const add = async (who: Pick<Phone, 'cookie'> = cook, body?: Uint8Array) => {
    const reply = await upload(who, body);
    assert.equal(reply.status, 201);
    return reply.body.id as string;
  };
  const media = (who: Pick<Phone, 'cookie'>, file: string) => fetch(`${api.url}/media/${file}`, { headers: { Cookie: who.cookie } });
  const put = (who: Phone, id: string, cover: string | null, photo: string | null = null, baseVersion: string | null = null) =>
    who.send('PUT', `/recipes/${id}`, {
      baseVersion,
      recipe: {
        title: 'Mondsuppe',
        description: '',
        minutes: null,
        basePortions: 4,
        tags: [],
        ingredients: [],
        coverImageId: cover,
        steps: [{ text: 'Rühren.', imageId: photo }],
      },
    });
  const files = () => fs.readdirSync(imagesPath(api.dataDir)).sort();
  const noLeftovers = () =>
    assert.deepEqual(fs.existsSync(uploadsPath(api.dataDir)) ? fs.readdirSync(uploadsPath(api.dataDir)) : [], []);
  return { ...api, cook, other, admin, upload, add, media, put, files, noLeftovers };
}

test('a photo comes back as WebP in two sizes, upright and without its location', async (t) => {
  const { cook, other, add, media, noLeftovers } = await studio(t);
  const original = await picture(4000, 2000)
    .withExif({ IFD0: { Make: 'Testkamera' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '48/1 8/1 0/1' } })
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer();
  const before = await sharp(original).metadata();
  assert.equal(before.orientation, 6);
  assert.ok(before.exif!.includes('Testkamera'));

  const id = await add(cook, original);
  for (const [file, width, height] of [[`${id}.webp`, 800, 1600], [`${id}-klein.webp`, 400, 800]] as const) {
    const reply = await media(other, file);
    assert.equal(reply.status, 200);
    assert.equal(reply.headers.get('Content-Type'), 'image/webp');
    assert.equal(reply.headers.get('Cache-Control'), 'private, max-age=31536000, immutable');
    const content = Buffer.from(await reply.arrayBuffer());
    const { format, width: w, height: h, exif, xmp, iptc, icc, orientation } = await sharp(content).metadata();
    assert.deepEqual([format, w, h], ['webp', width, height]);
    assert.deepEqual([exif, xmp, iptc, icc, orientation], [undefined, undefined, undefined, undefined, undefined]);
    assert.equal(content.includes('Testkamera'), false);
    // Turned to the right: what was left is now at the top.
    const [red, , blue] = await sharp(content).extract({ left: 10, top: 10, width: 1, height: 1 }).raw().toBuffer();
    assert.ok(red! > 200 && blue! < 60);
  }
  noLeftovers();
});

test('PNG and WebP work, a small photo is not enlarged', async (t) => {
  const { cook, add, media } = await studio(t);
  for (const content of [await picture().png().toBuffer(), await picture().webp().toBuffer()]) {
    const reply = await media(cook, `${await add(cook, content)}.webp`);
    const { width, height } = await sharp(Buffer.from(await reply.arrayBuffer())).metadata();
    assert.deepEqual([width, height], [400, 200]);
  }
});

test('photos with 48 megapixels work, also several at once', async (t) => {
  const { cook, add } = await studio(t);
  const content = await picture(8064, 6048).jpeg({ progressive: true }).toBuffer();
  const ids = await Promise.all([add(cook, content), add(cook, content), add(cook, content)]);
  assert.equal(new Set(ids).size, 3);
});

test('what is no usable photo is refused and leaves nothing behind', async (t) => {
  const { cook, upload, files, noLeftovers, db } = await studio(t);
  const heic = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic'), Buffer.alloc(100)]);
  const cases: [string, number, RegExp, Uint8Array | string][] = [
    ['text named as a photo', 415, /kein Foto/, 'Ich bin gar kein Foto.'],
    ['SVG', 415, /kein Foto/, '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'],
    ['GIF', 415, /kein Foto/, 'GIF89a'],
    ['HEIC', 415, /HEIC/, heic],
    ['only the beginning is right', 415, /lässt sich nicht lesen/, Buffer.concat([jpeg.subarray(0, 4), Buffer.alloc(500, 7)])],
    ['cut off', 415, /lässt sich nicht lesen/, jpeg.subarray(0, jpeg.length / 2)],
    ['too many pixels', 415, /viel zu groß/, await sharp({ create: { width: 9000, height: 6000, channels: 3, background: 'red' } }).png().toBuffer()],
    ['empty', 400, /kam leer an/, ''],
    ['too large', 413, /Höchstens 15 MB/, Buffer.concat([jpeg, Buffer.alloc(MAX_PHOTO_SIZE)])],
  ];
  for (const [name, status, message, content] of cases) {
    const reply = await upload(cook, content, { 'Content-Type': 'image/jpeg' });
    assert.equal(reply.status, status, name);
    assert.match(reply.body.error, message, name);
  }
  assert.equal((await upload(cook, '{}', { 'Content-Type': 'application/json' })).status, 400);
  assert.deepEqual(files(), []);
  assert.equal(db.prepare('SELECT count(*) FROM images').pluck().get(), 0);
  noLeftovers();
});

test('photos are only for people with an account of their own', async (t) => {
  const { cook, add, upload, media, phone, addUser, login, users } = await studio(t);
  const file = `${await add()}.webp`;
  addUser('Neuling', { waiting: true });
  const waiting = phone();
  await login(waiting, 'Neuling');
  for (const who of [phone(), waiting]) {
    const reply = await media(who, file);
    assert.equal(reply.status, 401);
    assert.equal(reply.headers.get('Cache-Control'), 'no-store');
  }
  assert.equal((await upload(phone())).status, 401);
  assert.equal((await upload(waiting)).status, 403);
  assert.equal((await upload(cook, jpeg, { Origin: 'https://example.com' })).status, 403);

  for (const name of ['', 'mundwerk.db', '..%2Fmundwerk.db', `${randomUUID()}.webp`, file.toUpperCase()]) {
    const reply = await media(cook, name);
    assert.equal(reply.status, 404, name);
    assert.equal(reply.headers.get('Cache-Control'), 'no-store');
  }
  users.setActive(cook.id, false);
  assert.equal((await media(cook, file)).status, 401);
});

test('a recipe takes only own photos that are not used elsewhere', async (t) => {
  const { cook, other, admin, add, put } = await studio(t);
  const [cover, photo, foreign] = [await add(), await add(), await add(other)];
  const id = randomUUID();
  const saved = await put(cook, id, cover, photo);
  assert.equal(saved.status, 200);
  assert.deepEqual([saved.body.coverImageId, saved.body.steps[0].imageId], [cover, photo]);
  assert.equal((await other.send('GET', '/recipes')).body[0].coverImageId, cover);

  const refused = async (who: Phone, ...args: [string | null, string | null]) => {
    const reply = await put(who, randomUUID(), ...args);
    assert.equal(reply.status, 400);
    return reply.body.error;
  };
  assert.match(await refused(cook, foreign, null), /Das Titelbild gibt es nicht mehr/);
  assert.match(await refused(cook, null, foreign), /Das Foto bei Schritt 1/);
  assert.match(await refused(cook, randomUUID(), null), /gibt es nicht mehr/);
  assert.match(await refused(cook, cover, null), /gibt es nicht mehr/, 'already in another recipe');
  assert.match(await refused(admin, foreign, null), /gibt es nicht mehr/, 'admins included');
  assert.match(await refused(cook, '../x', null), /stimmt etwas nicht/);

  // An admin may change the recipe and keeps or moves the photos that are in it.
  const swapped = await put(admin, id, photo, cover, saved.body.updatedAt);
  assert.deepEqual([swapped.body.coverImageId, swapped.body.steps[0].imageId], [photo, cover]);
  assert.equal((await put(other, id, null, null, swapped.body.updatedAt)).status, 403);
});

test('an app that knows no photos yet cannot remove them by accident', async (t) => {
  const { cook, add, put } = await studio(t);
  const id = randomUUID();
  const { body } = await put(cook, id, await add());
  const { coverImageId, ...recipe } = body;
  const reply = await cook.send('PUT', `/recipes/${id}`, { baseVersion: body.updatedAt, recipe: { ...recipe, title: 'Neu' } });
  assert.equal(reply.status, 400);
  assert.match(reply.body.error, /neue Version/);
  assert.equal((await cook.send('GET', `/recipes/${id}`)).body.coverImageId, coverImageId);
});

test('unused photos disappear after 30 days, those in the trash only after the recipe', async (t) => {
  const { cook, add, put, files, dataDir, clock, db } = await studio(t);
  t.mock.method(console, 'log', () => {});
  const clean = () => startCleanup({ db, dataDir, now: () => clock.time })();
  const names = (...ids: string[]) => ids.flatMap((id) => [`${id}-klein.webp`, `${id}.webp`]).sort();
  const [kept, replaced, trashed, unused] = [await add(), await add(), await add(), await add()];
  const id = randomUUID();
  const { body } = await put(cook, id, replaced, kept);
  const gone = randomUUID();
  await put(cook, gone, trashed);

  clock.time += 29 * DAY;
  clean();
  await put(cook, id, null, kept, body.updatedAt);
  await cook.send('DELETE', `/recipes/${gone}`);
  clean();
  assert.deepEqual(files(), names(kept, replaced, trashed, unused));

  clock.time += DAY;
  clean();
  assert.deepEqual(files(), names(kept, replaced, trashed), 'counts from the day it was last used');

  clock.time += 28 * DAY;
  clean();
  assert.deepEqual(files(), names(kept, replaced, trashed));
  clock.time += DAY;
  clean();
  assert.deepEqual(files(), names(kept, trashed), 'the recipe has just left the trash');
  clock.time += 30 * DAY;
  clean();
  assert.deepEqual(files(), names(kept));
});

test('leftovers of a crash are removed, unknown files are not', async (t) => {
  const { add, files, dataDir, clock, db } = await studio(t);
  const id = await add();
  const stray = `${randomUUID()}.webp`;
  const fresh = `${randomUUID()}.webp`;
  for (const name of [stray, fresh, 'notiz.txt']) fs.writeFileSync(path.join(imagesPath(dataDir), name), 'x');
  for (const name of [stray, 'notiz.txt', `${id}.webp`]) {
    fs.utimesSync(path.join(imagesPath(dataDir), name), new Date(0), new Date(0));
  }
  fs.mkdirSync(uploadsPath(dataDir), { recursive: true });
  fs.writeFileSync(path.join(uploadsPath(dataDir), 'half'), 'x');
  startCleanup({ db, dataDir, now: () => clock.time })();
  assert.deepEqual(files(), [`${id}-klein.webp`, `${id}.webp`, fresh, 'notiz.txt'].sort());
  assert.equal(fs.existsSync(uploadsPath(dataDir)), false);
});

test('an upload that is cut off leaves nothing behind', async (t) => {
  const { cook, url, files, noLeftovers } = await studio(t);
  const errors = t.mock.method(console, 'error', () => {});
  const headers = { Origin: ORIGIN, Cookie: cook.cookie, 'Content-Length': jpeg.length };
  const request = http.request(`${url}/api/images`, { method: 'POST', headers }).on('error', () => {});
  request.write(jpeg.subarray(0, 100));
  await new Promise((resolve) => setTimeout(resolve, 100));
  request.destroy();
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.deepEqual(files(), []);
  noLeftovers();
  assert.equal(errors.mock.callCount(), 0);
});
