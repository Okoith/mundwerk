import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { type TestContext, test } from 'node:test';
import { MAX_RECORDING_SIZE, rawResult } from '../../shared/draft.ts';
import { LIMITS } from '../../shared/recipe.ts';
import { startCleanup } from '../src/cleanup.ts';
import { recordingsPath, uploadsPath } from '../src/paths.ts';
import { StageError } from '../src/errors.ts';
import { ElevenLabs, Whisper } from '../src/speech.ts';
import { DAY, ORIGIN, type Phone, fakeTranscribers, startApi, testServices } from './api-helpers.ts';

/** Only the first bytes count here, whether it can be played is up to Whisper. */
const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(500, 7)]);
const mp4 = Buffer.concat([Buffer.from('\0\0\0\x1cftypiso5', 'latin1'), Buffer.alloc(500, 7)]);
const SAID = 'Vier Eier in die Pfanne schlagen.';

async function studio(t: TestContext, transcribers = fakeTranscribers()) {
  t.mock.method(console, 'error', () => {});
  const api = await startApi(t, { transcribers });
  const [cook, other, admin] = [
    await api.member('Topflappen'),
    await api.member('Nudelholz'),
    await api.member('Teekessel', { isAdmin: true }),
  ];
  async function record(who: Pick<Phone, 'cookie'>, id: string = randomUUID(), body: Uint8Array | string = webm, seconds = '102') {
    const response = await fetch(`${api.url}/api/drafts/${id}?seconds=${seconds}`, {
      method: 'POST',
      headers: { Origin: ORIGIN, Cookie: who.cookie, 'Content-Type': 'application/octet-stream' },
      body: body as BodyInit,
    });
    return { status: response.status, body: await response.json(), id };
  }
  const draft = async (who: Phone, id: string) => (await who.send('GET', `/drafts/${id}`)).body;
  /** Waits for a status, everything here takes milliseconds. */
  async function until(who: Phone, id: string, status: string) {
    for (let tries = 0; tries < 400; tries += 1) {
      const found = await draft(who, id);
      if (found.status === status) return found;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    return assert.fail(`The draft never became "${status}", but is ${JSON.stringify(await draft(who, id))}`);
  }
  const files = () => (fs.existsSync(recordingsPath(api.dataDir)) ? fs.readdirSync(recordingsPath(api.dataDir)) : []);
  const uploads = () => (fs.existsSync(uploadsPath(api.dataDir)) ? fs.readdirSync(uploadsPath(api.dataDir)) : []);
  return { ...api, transcribers, cook, other, admin, record, draft, until, files, uploads };
}

/** A promise that the test opens by hand. */
function gate() {
  let open = () => {};
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { open, opened };
}

test('a recording becomes text and waits on the start page of its owner', async (t) => {
  const { cook, record, until, files, transcribers } = await studio(t);
  let hotwords = '';
  transcribers.whisper.transcribe = async (file, options) => {
    assert.deepEqual(fs.readFileSync(file), webm);
    hotwords = options.hotwords;
    return { text: ` ${SAID} `, duration: 3 };
  };
  const { id, status } = await record(cook);
  assert.equal(status, 201);
  const ready = await until(cook, id, 'ready');
  assert.equal(ready.transcript, SAID);
  assert.deepEqual(ready.result, rawResult(SAID));
  assert.equal(hotwords, 'Olivenöl, Hummus');
  const [open] = (await cook.send('GET', '/drafts')).body;
  assert.deepEqual([open.id, open.status, open.seconds, open.error], [id, 'ready', 102, null]);
  // Until it is saved or discarded.
  assert.deepEqual(files(), [id]);
});

test('nobody else gets to a draft, admins neither', async (t) => {
  const { cook, other, admin, phone, record, until, draft, files } = await studio(t);
  const { id } = await record(cook);
  const before = await until(cook, id, 'ready');
  for (const who of [other, admin]) {
    assert.deepEqual((await who.send('GET', '/drafts')).body, []);
    for (const [method, address] of [['GET', ''], ['DELETE', ''], ['POST', '/retry'], ['POST', '/text']] as const) {
      const reply = await who.send(method, `/drafts/${id}${address}`);
      assert.deepEqual([reply.status, reply.body.code], [404, 'draft_gone'], `${method} ${address}`);
    }
    assert.equal((await record(who, id, mp4)).status, 404);
  }
  const stranger = phone();
  for (const [method, address] of [['GET', ''], ['GET', `/${id}`], ['POST', `/${id}`], ['POST', `/${id}/retry`], ['POST', `/${id}/text`], ['DELETE', `/${id}`]] as const) {
    assert.equal((await stranger.send(method, `/drafts${address}`)).status, 401);
  }
  const evil = await cook.send('DELETE', `/drafts/${id}`, undefined, { Origin: 'https://example.com' });
  assert.equal(evil.status, 403);
  assert.deepEqual(await draft(cook, id), before);
  assert.deepEqual(files(), [id]);
});

test('empty, foreign and huge files are refused and leave nothing behind', async (t) => {
  const { cook, record, files, uploads } = await studio(t);
  assert.equal((await record(cook, undefined, '')).status, 400);
  assert.equal((await record(cook, undefined, 'das ist keine Aufnahme')).status, 415);
  assert.equal((await record(cook, undefined, Buffer.from('\xff\xd8\xff photo named aufnahme.webm', 'latin1'))).status, 415);
  assert.equal((await record(cook, undefined, Buffer.concat([webm, Buffer.alloc(MAX_RECORDING_SIZE)]))).status, 413);
  assert.equal((await record(cook, 'keine-id')).status, 400);
  assert.deepEqual([files(), uploads(), (await cook.send('GET', '/drafts')).body], [[], [], []]);
  // Whatever the phone says about the length, it is only shown.
  const { id } = await record(cook, undefined, mp4, 'viel');
  assert.equal((await cook.send('GET', `/drafts/${id}`)).body.seconds, null);
});

test('a phone that dies while uploading leaves nothing, and can send again', async (t) => {
  const { cook, url, record, until, files, uploads } = await studio(t);
  const id = randomUUID();
  const address = new URL(`${url}/api/drafts/${id}?seconds=5`);
  const call = http.request(address, { method: 'POST', headers: { Origin: ORIGIN, Cookie: cook.cookie, 'Content-Length': 100_000 } });
  call.on('error', () => {});
  call.write(webm);
  for (let tries = 0; uploads().length === 0 && tries < 200; tries += 1) await new Promise((resolve) => setTimeout(resolve, 5));
  call.destroy();
  for (let tries = 0; uploads().length > 0 && tries < 200; tries += 1) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual([files(), uploads(), (await cook.send('GET', '/drafts')).body], [[], [], []]);
  assert.equal((await record(cook, id)).status, 201);
  await until(cook, id, 'ready');
});

test('the same recording sent twice is listened to once', async (t) => {
  const { cook, record, until, transcribers } = await studio(t);
  let calls = 0;
  transcribers.whisper.transcribe = async () => ({ text: `${SAID} ${(calls += 1)}`, duration: 3 });
  const id = randomUUID();
  const replies = await Promise.all([record(cook, id), record(cook, id)]);
  assert.deepEqual(replies.map(({ status }) => status), [201, 201]);
  await until(cook, id, 'ready');
  assert.deepEqual((await record(cook, id)).body, { id, isSaved: false });
  assert.equal((await cook.send('GET', '/drafts')).body.length, 1);
  assert.equal(calls, 1);
});

test('saving the recipe removes draft and recording, also if the phone sends both again', async (t) => {
  const { cook, other, record, until, files } = await studio(t);
  const { id } = await record(cook);
  const { result } = await until(cook, id, 'ready');
  const body = { baseVersion: null, recipe: { ...result.recipe, title: 'Mondeier' } };
  // An id that belongs to someone else's draft does not reach it.
  assert.equal((await other.send('PUT', `/recipes/${randomUUID()}`, body)).status, 200);
  assert.deepEqual(files(), [id]);
  for (let time = 0; time < 2; time += 1) assert.equal((await cook.send('PUT', `/recipes/${id}`, body)).status, 200);
  assert.deepEqual([files(), (await cook.send('GET', '/drafts')).body], [[], []]);
  assert.deepEqual((await record(cook, id)).body, { id, isSaved: true });
  assert.deepEqual(files(), []);
});

test('one at a time, and the others are told that they wait', async (t) => {
  const { cook, other, record, until, draft, transcribers, clock } = await studio(t);
  const { open, opened } = gate();
  let atOnce = 0;
  let most = 0;
  transcribers.whisper.transcribe = async (_file, { onProgress }) => {
    most = Math.max(most, (atOnce += 1));
    onProgress({ done: 0, duration: 100, elapsed: 0 });
    onProgress({ done: 25, duration: 100, elapsed: 10 });
    await opened;
    atOnce -= 1;
    return { text: SAID, duration: 100 };
  };
  const first = await record(cook);
  clock.time += 1000;
  const second = await record(other);
  const running = await until(cook, first.id, 'transcribing');
  assert.equal(running.isWaiting, false);
  assert.deepEqual(running.progress, { share: 0.25, remainingSeconds: 30 });
  const waiting = await draft(other, second.id);
  assert.deepEqual([waiting.status, waiting.isWaiting, waiting.progress], ['uploaded', true, null]);
  open();
  await until(other, second.id, 'ready');
  assert.equal(most, 1);
});

test('without a pace there is no guess how long it takes', async (t) => {
  const { cook, record, until, transcribers } = await studio(t);
  const { open, opened } = gate();
  transcribers.whisper.transcribe = async (_file, { onProgress }) => {
    onProgress({ done: 0, duration: 100, elapsed: 0 });
    await opened;
    return { text: SAID, duration: 100 };
  };
  const { id } = await record(cook);
  assert.deepEqual((await until(cook, id, 'transcribing')).progress, { share: 0, remainingSeconds: null });
  open();
  await until(cook, id, 'ready');
});

test('Whisper that is only starting is waited for', async (t) => {
  const { cook, record, until, transcribers } = await studio(t);
  let calls = 0;
  transcribers.whisper.transcribe = async () => {
    if ((calls += 1) < 4) throw new StageError('listening_unavailable', { isTemporary: true });
    return { text: SAID, duration: 3 };
  };
  await until(cook, (await record(cook)).id, 'ready');
  assert.equal(calls, 4);
});

test('a failure says what happened, keeps the recording and can be repeated', async (t) => {
  const { cook, record, until, files, transcribers } = await studio(t);
  const listen = transcribers.whisper.transcribe;
  for (const [code, says] of [
    ['listening_unavailable', /antwortet gerade nicht/],
    ['listening_died', /ausgefallen/],
    ['recording_unreadable', /nicht lesen/],
    ['recording_too_long', /zu lang/],
  ] as const) {
    transcribers.whisper.transcribe = async () => {
      throw new StageError(code);
    };
    const { id } = await record(cook);
    assert.match((await until(cook, id, 'failed')).error, says);
    assert.ok(files().includes(id));
    transcribers.whisper.transcribe = listen;
    assert.equal((await cook.send('POST', `/drafts/${id}/retry`)).body.error, null);
    await until(cook, id, 'ready');
  }
  transcribers.whisper.transcribe = async () => ({ text: '  ', duration: 3 });
  const { id } = await record(cook);
  assert.match((await until(cook, id, 'failed')).error, /nichts zu verstehen/);
  // Nothing was heard, so there is nothing to go on with either.
  assert.equal((await cook.send('POST', `/drafts/${id}/text`)).status, 409);
});

test('discarding stops the work and removes the recording', async (t) => {
  const { cook, record, until, files, transcribers } = await studio(t);
  let stopped = false;
  transcribers.whisper.transcribe = (_file, { signal }) =>
    new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => {
        stopped = true;
        reject(signal.reason);
      });
    });
  const { id } = await record(cook);
  await until(cook, id, 'transcribing');
  assert.equal((await cook.send('DELETE', `/drafts/${id}`)).status, 204);
  assert.equal((await cook.send('GET', `/drafts/${id}`)).status, 404);
  assert.equal(stopped, true);
  assert.deepEqual(files(), []);
  transcribers.whisper.transcribe = async () => ({ text: SAID, duration: 3 });
  await until(cook, (await record(cook)).id, 'ready');
});

test('after a restart it goes on, but not forever', async (t) => {
  const { cook, db, dataDir, services, record, until, transcribers, clock } = await studio(t);
  const hang: typeof transcribers.whisper.transcribe = (_file, { signal }) =>
    new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
  transcribers.whisper.transcribe = hang;
  const { id } = await record(cook);
  await until(cook, id, 'transcribing');
  const restart = async () => {
    const next = testServices({ db, dataDir, transcribers, now: () => clock.time });
    next.queue.start();
    return next;
  };
  await services.queue.stop();
  // As the crash has left it, not failed.
  assert.equal((await cook.send('GET', `/drafts/${id}`)).body.status, 'transcribing');

  let running = await restart();
  transcribers.whisper.transcribe = async () => ({ text: SAID, duration: 3 });
  await running.queue.stop();
  running = await restart();
  await until(cook, id, 'ready');
  await running.queue.stop();

  // One that takes the server down every time.
  db.prepare("UPDATE drafts SET status = 'transcribing', transcript = NULL, payload = NULL, attempts = 3 WHERE id = ?").run(id);
  running = await restart();
  assert.match((await until(cook, id, 'failed')).error, /mehrmals unterbrochen/);
  await running.queue.stop();
});

test('what was heard before a crash is not listened to again', async (t) => {
  const { cook, db, services, record, until, transcribers } = await studio(t);
  const { id } = await record(cook);
  await until(cook, id, 'ready');
  db.prepare("UPDATE drafts SET status = 'structuring', payload = NULL WHERE id = ?").run(id);
  transcribers.whisper.transcribe = async () => assert.fail('listened twice');
  services.queue.wake();
  assert.equal((await until(cook, id, 'ready')).transcript, SAID);
});

test('a draft whose recording a restore has taken away says so', async (t) => {
  const { cook, db, dataDir, services, record, until } = await studio(t);
  await services.queue.stop();
  const { id } = await record(cook);
  fs.rmSync(path.join(recordingsPath(dataDir), id));
  services.queue.start();
  assert.match((await until(cook, id, 'failed')).error, /gibt es nicht mehr.*zurückgesetzt/);
  // Also if it had failed before, for another reason.
  db.prepare("UPDATE drafts SET error = 'listening_died' WHERE id = ?").run(id);
  assert.match((await until(cook, id, 'failed')).error, /gibt es nicht mehr.*zurückgesetzt/);
  assert.equal(db.prepare('SELECT count(*) FROM drafts').pluck().get(), 1);
});

test('drafts and recordings disappear after 30 days, and not before', async (t) => {
  const { cook, db, dataDir, services, record, until, files, clock } = await studio(t);
  const { id } = await record(cook);
  await until(cook, id, 'ready');
  const [fresh, old] = ['left-by-a-restore', 'forgotten'].map((name) => path.join(recordingsPath(dataDir), name)) as [string, string];
  for (const file of [fresh, old]) fs.writeFileSync(file, webm);
  const clean = () => startCleanup({ db, dataDir, drafts: services.drafts, now: () => clock.time })();
  const setAge = (file: string, days: number) => fs.utimesSync(file, 0, (clock.time - days * DAY) / 1000);
  clock.time += 29 * DAY;
  setAge(fresh, 1);
  setAge(old, 31);
  t.mock.method(console, 'log', () => {});
  clean();
  assert.deepEqual(files().sort(), [id, 'left-by-a-restore'].sort());
  clock.time += DAY;
  clean();
  assert.deepEqual(files(), ['left-by-a-restore']);
  assert.deepEqual((await cook.send('GET', '/drafts')).body, []);
});

test('only admins switch the speech recognition, and only to what works', async (t) => {
  const { cook, admin, record, until, transcribers } = await studio(t);
  for (const method of ['GET', 'PATCH']) {
    const reply = await cook.send(method, '/admin/speech', method === 'GET' ? undefined : { service: 'elevenlabs' });
    assert.deepEqual([reply.status, reply.body.code], [403, 'admin_required']);
  }
  assert.deepEqual((await admin.send('GET', '/admin/speech')).body, {
    service: 'whisper',
    useWordList: true,
    whisper: 'unloaded',
    elevenLabsProblem: null,
  });
  transcribers.elevenlabs = new ElevenLabs('');
  const refused = await admin.send('PATCH', '/admin/speech', { service: 'elevenlabs' });
  assert.equal(refused.status, 400);
  assert.match(refused.body.error, /Schlüssel fehlt/);
  assert.match((await admin.send('GET', '/admin/speech')).body.elevenLabsProblem, /ELEVENLABS_API_KEY/);
  for (const body of [{ service: 'google' }, { useWordList: 'ja' }]) {
    assert.equal((await admin.send('PATCH', '/admin/speech', body)).status, 400);
  }

  let hotwords = 'unset';
  transcribers.whisper.transcribe = async (_file, options) => {
    hotwords = options.hotwords;
    return { text: SAID, duration: 3 };
  };
  assert.equal((await admin.send('PATCH', '/admin/speech', { useWordList: false })).body.useWordList, false);
  await until(cook, (await record(cook)).id, 'ready');
  assert.equal(hotwords, '');
});

test('a switch counts for new recordings, and nothing goes to ElevenLabs on its own', async (t) => {
  const { cook, admin, record, until, transcribers } = await studio(t);
  const { open, opened } = gate();
  transcribers.whisper.transcribe = async () => {
    await opened;
    throw new StageError('listening_died');
  };
  let sent = 0;
  transcribers.elevenlabs.transcribe = async () => ({ text: `Außerhalb ${(sent += 1)}`, duration: 3 });
  const { id } = await record(cook);
  await until(cook, id, 'transcribing');
  assert.equal((await admin.send('PATCH', '/admin/speech', { service: 'elevenlabs' })).status, 200);
  open();
  await until(cook, id, 'failed');
  assert.equal(sent, 0);
  assert.equal((await until(cook, (await record(cook)).id, 'ready')).transcript, 'Außerhalb 1');
  await admin.send('PATCH', '/admin/speech', { service: 'whisper' });
  transcribers.elevenlabs.transcribe = async () => assert.fail('a recording left the server');
  transcribers.whisper.transcribe = async () => ({ text: SAID, duration: 3 });
  await cook.send('POST', `/drafts/${id}/retry`);
  assert.equal((await until(cook, id, 'ready')).transcript, SAID);
});

/** A service that answers what the test wants. */
async function service(t: TestContext, answer: http.RequestListener) {
  const server = http.createServer(answer).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const file = path.join(fs.mkdtempSync('/tmp/mundwerk-test-'), 'aufnahme');
  fs.writeFileSync(file, webm);
  t.after(() => fs.rmSync(path.dirname(file), { recursive: true }));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, file };
}

const line = (event: object) => `${JSON.stringify(event)}\n`;
const failsWith = (code: string) => (error: unknown) => error instanceof StageError && error.code === code;

test('Whisper: reads the events, however they are cut into pieces', async (t) => {
  let asked = '';
  const { url, file } = await service(t, async (req, res) => {
    asked = new URL(req.url!, 'http://whisper').searchParams.get('hotwords')!;
    let size = 0;
    for await (const chunk of req) size += (chunk as Buffer).length;
    assert.equal(size, webm.length);
    const text = Buffer.from(
      line({ type: 'waiting' }) + line({ type: 'progress', done: 5, duration: 10, seconds: 2 }) + line({ type: 'result', text: 'Öl', duration: 10 }),
    );
    for (let start = 0; start < text.length; start += 7) {
      res.write(text.subarray(start, start + 7));
      await new Promise((resolve) => setImmediate(resolve));
    }
    res.end();
  });
  const progress: unknown[] = [];
  const signal = new AbortController().signal;
  const heard = await new Whisper(url).transcribe(file, { hotwords: 'Crème fraîche, Öl', signal, onProgress: (step) => progress.push(step) });
  assert.deepEqual(heard, { text: 'Öl', duration: 10 });
  assert.deepEqual(progress, [{ done: 5, duration: 10, elapsed: 2 }]);
  assert.equal(asked, 'Crème fraîche, Öl');
});

test('Whisper: every way to fail has its own reason', async (t) => {
  let answer: http.RequestListener = () => {};
  const { url, file } = await service(t, (req, res) => (req.resume(), answer(req, res)));
  const run = (address = url) =>
    new Whisper(address).transcribe(file, { hotwords: '', signal: new AbortController().signal, onProgress() {} });
  await assert.rejects(run('http://127.0.0.1:1'), (error: StageError) => error.code === 'listening_unavailable' && error.isTemporary);
  answer = (_req, res) => res.writeHead(503).end('{}');
  await assert.rejects(run(), failsWith('listening_unavailable'));
  answer = (_req, res) => res.writeHead(500).end();
  await assert.rejects(run(), failsWith('listening_failed'));
  for (const [code, expected] of [['died', 'listening_died'], ['too_long', 'recording_too_long'], ['unreadable', 'recording_unreadable']] as const) {
    answer = (_req, res) => res.end(line({ type: 'error', code }));
    await assert.rejects(run(), failsWith(expected));
  }
  answer = (_req, res) => res.end(line({ type: 'progress', done: 1, duration: 9, seconds: 1 }));
  await assert.rejects(run(), failsWith('listening_died'));
  answer = (_req, res) => {
    res.write(line({ type: 'waiting' }));
    setTimeout(() => res.destroy(), 20);
  };
  await assert.rejects(run(), failsWith('listening_died'));
  assert.equal(await new Whisper('http://127.0.0.1:1').state(), 'unreachable');
  answer = (_req, res) => res.end(JSON.stringify({ status: 'ok', loaded: true, busy: false }));
  assert.equal(await new Whisper(url).state(), 'loaded');
});

test('ElevenLabs: sends the recording once and never says the key', async (t) => {
  let calls = 0;
  let status = 200;
  let body = '';
  const { url, file } = await service(t, async (req, res) => {
    calls += 1;
    assert.equal(req.url, '/v1/speech-to-text');
    assert.equal(req.headers['xi-api-key'], 'geheim-1');
    body = '';
    for await (const chunk of req) body += (chunk as Buffer).toString('latin1');
    res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ text: ' Hallo ', audio_duration_secs: 4.5 }));
  });
  const scribe = new ElevenLabs('geheim-1', url);
  const run = () => scribe.transcribe(file, { signal: new AbortController().signal });
  assert.deepEqual(await run(), { text: 'Hallo', duration: 4.5 });
  assert.match(body, /name="model_id"\r\n\r\nscribe_v3/);
  assert.match(body, /name="language_code"\r\n\r\nde/);
  calls = 0;
  for (const [answered, code] of [[401, 'service_key_invalid'], [422, 'recording_unreadable'], [500, 'service_unavailable']] as const) {
    status = answered;
    await assert.rejects(run(), (error: Error) => failsWith(code)(error) && !JSON.stringify(error, Object.getOwnPropertyNames(error)).includes('geheim'));
  }
  assert.equal(calls, 3);
  await assert.rejects(new ElevenLabs('', url).transcribe(file, { signal: new AbortController().signal }), failsWith('service_key_missing'));
});

test('text without a recipe becomes steps that fit', () => {
  assert.deepEqual(rawResult(' Eins. Zwei. ').recipe.steps, [{ text: 'Eins. Zwei.', imageId: null, ingredients: [] }]);
  const sentence = 'Das Gemüse in kleine Würfel schneiden. ';
  const { steps } = rawResult(sentence.repeat(120)).recipe;
  assert.equal(steps.map(({ text }) => text).join(' '), sentence.repeat(120).trim());
  assert.ok(steps.length > 1 && steps.every(({ text }) => text.length <= LIMITS.stepText && text.endsWith('.')));
  assert.equal(rawResult('x'.repeat(5000)).recipe.steps.length, 3);
});
