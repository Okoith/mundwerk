import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { type TestContext, test } from 'node:test';
import type { AiUsage } from '../../shared/usage.ts';
import { DAY, ORIGIN, type Phone, fakeTranscribers, startApi, testServices } from './api-helpers.ts';
import { type FakeAnswer, SAID, fakeClaude, heardRecipe } from './claude-helpers.ts';

const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(500, 7)]);
/** 6000 tokens in and 900 out at 2 and 10 dollars per million. */
const COST = 0.021;

const note = (changes = {}) => ({
  title: '',
  description: '',
  minutes: null,
  basePortions: 4,
  tags: [],
  coverImageId: null,
  ingredients: [{ amount: 500, unit: 'g', name: 'mondkartofeln' }],
  steps: [{ text: 'kochen, 20 min', imageId: null, ingredients: [] }],
  ...changes,
});
const smooth = (changes = {}) => ({
  title: 'Mondkartoffeln',
  description: '',
  minutes: null,
  ingredients: [{ from: 0, name: 'Mondkartoffeln', amount: 500, unit: 'g', quote: null }],
  steps: [{ from: [0], text: '20 Minuten kochen.', ingredients: [{ index: 0, share: 1 }] }],
  ...changes,
});

async function studio(t: TestContext, model = 'claude-sonnet-5-6') {
  const log = t.mock.method(console, 'error', () => {});
  const claude = await fakeClaude(t);
  claude.options.model = model;
  const transcribers = fakeTranscribers();
  let listened = 0;
  transcribers.whisper.transcribe = async () => {
    listened += 1;
    return { text: SAID, duration: 60 };
  };
  const api = await startApi(t, { claude: claude.options, transcribers });
  const [cook, other, admin] = [await api.member('Topflappen'), await api.member('Nudelholz'), await api.member('Teekessel', { isAdmin: true })];

  async function until(who: Phone, path: string, isDone: (status: string) => boolean = (status) => ['ready', 'failed'].includes(status)) {
    for (let tries = 0; tries < 600; tries += 1) {
      const { body } = await who.send('GET', path);
      if (isDone(body.status)) return body;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    return assert.fail(`${path} never got there`);
  }
  async function record(who: Phone = cook, id: string = randomUUID()) {
    const headers = { Origin: ORIGIN, Cookie: who.cookie, 'Content-Type': 'application/octet-stream' };
    assert.equal((await fetch(`${api.url}/api/drafts/${id}`, { method: 'POST', headers, body: webm })).status, 201);
    return id;
  }
  async function tidy(who: Phone = cook, recipe: object = note(), id: string = randomUUID()) {
    const reply = await who.send('PUT', `/tidy/${id}`, { recipe });
    return { ...reply, id };
  }
  const usage = async (): Promise<AiUsage> => (await admin.send('GET', '/admin/ai-usage')).body;
  const rows = () => api.db.prepare('SELECT purpose, status, error, cost, is_estimate AS isEstimate, input_tokens AS input, output_tokens AS output FROM ai_usage ORDER BY rowid').all() as Record<string, unknown>[];
  const logged = () => JSON.stringify(log.mock.calls.map((call) => call.arguments));
  return { ...api, claude, transcribers, cook, other, admin, until, record, tidy, usage, rows, logged, listened: () => listened };
}

test('a recording becomes a recipe with questions, and the call is in the ledger', async (t) => {
  const { claude, cook, record, until, usage, rows } = await studio(t);
  claude.answer = () => ({ data: heardRecipe() });
  const draft = await until(cook, `/drafts/${await record()}`);
  assert.equal(draft.status, 'ready');
  assert.deepEqual([draft.title, draft.result.recipe.ingredients[0].amount, draft.result.questions.length], ['Mondfladen', 250, 3]);

  const [request] = claude.requests;
  assert.deepEqual([request!.key, request!.model, request!.output_config.format.type], ['sk-test', 'claude-sonnet-5-6', 'json_schema']);
  // The text is data next to the instructions, never a part of them.
  assert.equal(JSON.parse(request!.messages[0]!.content).transcript, SAID);
  assert.ok(!request!.system.includes('Mondmehl') && request!.system.includes('Hummus'));

  assert.deepEqual(rows(), [{ purpose: 'recording', status: 'ok', error: null, cost: COST * 1e6, isEstimate: 0, input: 6000, output: 900 }]);
  const { months, monthLimit, dayLimit, problem, model } = await usage();
  assert.deepEqual([monthLimit, dayLimit, problem, model], [8, 20, null, 'claude-sonnet-5-6']);
  assert.deepEqual(months, [
    { month: '2026-01', cost: COST, calls: 1, hasEstimate: false, people: [{ id: cook.id, name: 'Topflappen', isPainted: false, calls: 1, cost: COST }] },
  ]);
});

test('whatever goes wrong with Claude: the text stays, listening is not repeated', async (t) => {
  const { claude, cook, record, until, rows, usage, logged, listened } = await studio(t);
  const spendCap = { error_code: 'enforced_spend_limit_reached' };
  const cases: [string, FakeAnswer, RegExp, { calls?: number; isFree?: boolean; admin?: RegExp }][] = [
    ['tidy_key_invalid', { status: 401, type: 'authentication_error' }, /Schlüssel/, { isFree: true, admin: /ANTHROPIC_API_KEY/ }],
    ['tidy_billing', { status: 402, type: 'billing_error' }, /Guthaben/, { isFree: true, admin: /Console/ }],
    ['tidy_billing', { status: 429, type: 'rate_limit_error', details: spendCap }, /Guthaben/, { isFree: true, admin: /Console/ }],
    ['tidy_model_unknown', { status: 404, type: 'not_found_error' }, /Modell/, { isFree: true, admin: /ANTHROPIC_MODEL/ }],
    ['tidy_not_accepted', { status: 400, type: 'invalid_request_error' }, /nicht angenommen/, { isFree: true, admin: /Ausgabenlimit/ }],
    ['tidy_unavailable', { status: 529, type: 'overloaded_error' }, /überlastet/, { calls: 3, isFree: true }],
    ['tidy_unavailable', { status: 500 }, /überlastet/, { calls: 3, isFree: true }],
    // Nobody waits five minutes for that.
    ['tidy_unavailable', { status: 429, type: 'rate_limit_error', headers: { 'retry-after': '300' } }, /überlastet/, { isFree: true }],
    ['tidy_refused', { stop: 'refusal' }, /wollte diesen Text nicht/, {}],
    ['tidy_incomplete', { data: '{"title": "Mond', stop: 'max_tokens' }, /zu lang/, {}],
    ['tidy_unusable', { data: heardRecipe(), stop: 'schema_enforcement_failed' }, /nicht zu gebrauchen/, {}],
    ['tidy_unusable', { data: '{"title": "Mond' }, /nicht zu gebrauchen/, {}],
    ['tidy_no_recipe', { data: { title: 'Nichts' } }, /kein Rezept/, {}],
    ['tidy_cut_off', { breaks: true }, /abgebrochen/, {}],
  ];
  claude.answer = () => ({ stop: 'refusal' });
  const id = await record();
  await until(cook, `/drafts/${id}`);
  for (const [code, answer, message, { calls = 1, isFree = false, admin }] of cases) {
    const before = claude.requests.length;
    claude.answer = () => answer;
    await cook.send('POST', `/drafts/${id}/retry`);
    const draft = await until(cook, `/drafts/${id}`);
    assert.deepEqual([draft.status, draft.transcript], ['failed', SAID], code);
    assert.match(draft.error, message);
    assert.equal(claude.requests.length - before, calls, code);
    const last = rows().at(-1)!;
    assert.deepEqual([last.status, last.error, last.cost === 0], ['failed', code, isFree], code);
    const { lastFailure } = await usage();
    if (admin) assert.match(lastFailure!, admin);
    else assert.equal(lastFailure, null, code);
  }
  assert.equal(listened(), 1);
  // What was cut off counts with the most it can have cost.
  assert.equal(rows().at(-1)!.isEstimate, 1);
  assert.ok((rows().at(-1)!.cost as number) > COST * 1e6);
  for (const secret of ['GEHEIM', 'sk-test', 'Mondmehl']) assert.ok(!logged().includes(secret), secret);

  // Goes on with what was heard, without Claude.
  const { body } = await cook.send('POST', `/drafts/${id}/text`);
  assert.equal(body.result.recipe.steps[0].text, SAID);
});

test('a short overload passes unnoticed', async (t) => {
  const { claude, cook, record, until, rows } = await studio(t);
  claude.answer = (_request, count) => (count < 3 ? { status: 529, type: 'overloaded_error' } : { data: heardRecipe() });
  assert.equal((await until(cook, `/drafts/${await record()}`)).status, 'ready');
  assert.deepEqual(rows().map(({ status }) => status), ['ok']);
});

test('an answer that takes forever is given up', async (t) => {
  const { claude, db, dataDir } = await studio(t);
  const { writer } = testServices({ db, dataDir, claude: { ...claude.options, timeLimit: 50 } });
  claude.answer = () => ({ until: new Promise(() => {}) });
  await assert.rejects(writer.fromTranscript(SAID, null), { code: 'tidy_slow' });
  assert.equal(claude.requests.length, 1);
});

test('without a key everything works except tidying up', async (t) => {
  const { claude, admin, cook, db, dataDir } = await studio(t);
  const without = testServices({ db, dataDir, claude: { ...claude.options, apiKey: '' } });
  assert.match(without.writer.problem!, /ANTHROPIC_API_KEY/);
  const unknown = testServices({ db, dataDir, claude: { ...claude.options, model: 'claude-traum-9' } });
  assert.match(unknown.writer.problem!, /claude-traum-9.*claude-sonnet-5-6/);
  assert.equal((await cook.send('GET', '/session')).body.canTidy, true);

  const plain = await startApi(t);
  const [person, chief] = [await plain.member('Topflappen'), await plain.member('Teekessel', { isAdmin: true })];
  assert.equal((await person.send('GET', '/session')).body.canTidy, false);
  const refused = await person.send('PUT', `/tidy/${randomUUID()}`, { recipe: note() });
  assert.deepEqual([refused.status, /nicht eingerichtet/.test(refused.body.error)], [409, true]);
  assert.match((await chief.send('GET', '/admin/ai-usage')).body.problem, /Schlüssel fehlt/);
  // Not even the shape of the key gets out.
  assert.ok(!JSON.stringify((await admin.send('GET', '/admin/ai-usage')).body).includes('sk-test'));
  assert.equal(claude.requests.length, 0);
});

test('tidying up in the editor is a proposal and saves nothing', async (t) => {
  const { claude, cook, tidy, until, db, rows } = await studio(t);
  claude.answer = () => ({ data: smooth() });
  const { id, status, body } = await tidy();
  assert.deepEqual([status, body.status, body.result], [201, 'waiting', null]);
  // The answer got lost, the phone asks again.
  await tidy(cook, note({ title: 'Etwas anderes' }), id);
  const job = await until(cook, `/tidy/${id}`);
  assert.deepEqual([job.status, job.input, job.result.title, job.result.steps[0].text], ['ready', note(), 'Mondkartoffeln', '20 Minuten kochen.']);
  await tidy(cook, note(), id);
  assert.equal(claude.requests.length, 1);
  assert.equal(rows()[0]!.purpose, 'tidy');
  assert.equal(db.prepare('SELECT count(*) FROM recipes').pluck().get(), 0);
  assert.equal((await cook.send('DELETE', `/tidy/${id}`)).status, 204);
  assert.equal((await cook.send('GET', `/tidy/${id}`)).body.code, 'tidy_gone');
});

test('a changed amount or a lost photo is refused, however good the rest looks', async (t) => {
  const { claude, cook, tidy, until, rows } = await studio(t);
  const photo = randomUUID();
  const recipe = note({ steps: [{ text: 'kochen, 20 min', imageId: photo, ingredients: [] }, { text: 'essen', imageId: null, ingredients: [] }] });
  const other = [{ from: 0, name: 'Mondkartoffeln', amount: 5, unit: 'g', quote: null }];
  for (const data of [smooth({ ingredients: other }), smooth({ steps: [{ from: [0, 1], text: '20 Minuten kochen und essen.', ingredients: [] }] })]) {
    claude.answer = () => ({ data });
    const job = await until(cook, `/tidy/${(await tidy(cook, recipe)).id}`);
    assert.deepEqual([job.status, job.result], ['failed', null]);
    assert.match(job.error, /Mengen, Fotos/);
    // Paid all the same.
    assert.deepEqual([rows().at(-1)!.error, rows().at(-1)!.cost], ['tidy_unsafe', COST * 1e6]);
  }
});

test('nobody gets to the proposals of others, and input is checked', async (t) => {
  const { claude, cook, other, admin, phone, tidy, until } = await studio(t);
  claude.answer = () => ({ data: smooth() });
  const { id } = await tidy();
  await until(cook, `/tidy/${id}`);
  for (const stranger of [other, admin]) {
    assert.equal((await stranger.send('GET', `/tidy/${id}`)).status, 404);
    assert.equal((await stranger.send('DELETE', `/tidy/${id}`)).status, 404);
    assert.equal((await tidy(stranger, note(), id)).status, 404);
  }
  assert.equal((await phone().send('PUT', `/tidy/${randomUUID()}`, { recipe: note() })).status, 401);
  assert.equal((await tidy(cook, note({ ingredients: [], steps: [] }))).status, 400);
  assert.equal((await tidy(cook, note({ basePortions: 99 }))).status, 400);
  assert.equal((await tidy(cook, note(), 'kein-id')).status, 400);
  assert.equal(claude.requests.length, 1);
});

test('the limits hold, and an admin can change them', async (t) => {
  const { claude, cook, other, admin, clock, tidy, until, db } = await studio(t);
  claude.answer = () => ({ data: smooth() });
  const run = async (who: typeof cook) => until(who, `/tidy/${(await tidy(who)).id}`);
  for (const who of [cook, other]) assert.equal((await who.send('PATCH', '/admin/ai-usage', { dayLimit: 200 })).status, 403);
  for (const wrong of [{ dayLimit: 1.5 }, { dayLimit: -1 }, { dayLimit: '7' }, { monthLimit: 5000 }, { monthLimit: null }, { monthLimit: -1 }]) {
    assert.equal((await admin.send('PATCH', '/admin/ai-usage', wrong)).status, 400);
  }

  assert.equal((await admin.send('PATCH', '/admin/ai-usage', { dayLimit: 2 })).body.dayLimit, 2);
  assert.equal((await run(cook)).status, 'ready');
  // What cost nothing does not use anything up.
  claude.answer = () => ({ status: 529, type: 'overloaded_error' });
  assert.equal((await run(cook)).status, 'failed');
  claude.answer = () => ({ data: smooth() });
  assert.equal((await run(cook)).status, 'ready');
  assert.match((await run(cook)).error, /heute/);
  assert.equal((await run(other)).status, 'ready');
  clock.time += DAY;
  assert.equal((await run(cook)).status, 'ready');

  const spent = db.prepare('SELECT sum(cost) FROM ai_usage').pluck().get() as number;
  await admin.send('PATCH', '/admin/ai-usage', { monthLimit: spent / 1e6 + 0.05 });
  const calls = claude.requests.length;
  // There is something left, but a call could cost more than that.
  assert.match((await run(other)).error, /diesen Monat/);
  assert.equal(claude.requests.length, calls);
  clock.time += 31 * DAY;
  await admin.send('PATCH', '/admin/ai-usage', { monthLimit: 1 });
  assert.equal((await run(other)).status, 'ready');
  assert.deepEqual((await admin.send('GET', '/admin/ai-usage')).body.months.map(({ month }: { month: string }) => month), ['2026-02', '2026-01']);
});

test('two calls at once cannot pass the limit together', async (t) => {
  const { claude, cook, other, admin, tidy, until } = await studio(t);
  await admin.send('PATCH', '/admin/ai-usage', { monthLimit: 0.15 });
  let open = () => {};
  const gate = new Promise<void>((resolve) => (open = resolve));
  claude.answer = () => ({ data: smooth(), until: gate });
  const [first, second] = [await tidy(cook), await tidy(other)];
  assert.match((await until(other, `/tidy/${second.id}`)).error, /diesen Monat/);
  open();
  assert.equal((await until(cook, `/tidy/${first.id}`)).status, 'ready');
});

test('a stop lets a paid call finish, a crash repeats it once', async (t) => {
  const { claude, cook, services, db, dataDir, tidy, until, rows, listened, record } = await studio(t);
  let open = () => {};
  const gate = new Promise<void>((resolve) => (open = resolve));
  claude.answer = (request) => ({ data: request.system.includes('gesprochenen') ? heardRecipe() : smooth(), until: gate });
  const [draftId, { id: jobId }] = [await record(), await tidy()];
  for (let tries = 0; claude.requests.length < 2 && tries < 400; tries += 1) await new Promise((resolve) => setTimeout(resolve, 5));
  const stopped = services.stop();
  setTimeout(open, 20);
  await stopped;
  assert.deepEqual(db.prepare('SELECT status FROM drafts UNION ALL SELECT status FROM tidy_jobs').pluck().all(), ['ready', 'ready']);
  assert.equal(claude.requests.length, 2);

  // As if the power had gone while Claude was writing.
  db.exec("UPDATE drafts SET status = 'structuring', payload = NULL; UPDATE tidy_jobs SET status = 'waiting', result = NULL; UPDATE ai_usage SET status = 'running', is_estimate = 1");
  const next = testServices({ db, dataDir, claude: claude.options });
  next.start();
  await until(cook, `/drafts/${draftId}`);
  await until(cook, `/tidy/${jobId}`);
  await next.stop();
  assert.equal(claude.requests.length, 4);
  assert.equal(listened(), 1);
  assert.deepEqual(rows().map(({ status, error }) => [status, error]), [['failed', 'interrupted'], ['failed', 'interrupted'], ['ok', null], ['ok', null]]);
});

test('discarding stops the call, and only the latest proposal of a person counts', async (t) => {
  const { claude, cook, tidy, until, db, rows } = await studio(t);
  claude.answer = () => ({ until: new Promise(() => {}) });
  const first = await tidy();
  for (let tries = 0; claude.requests.length < 1 && tries < 400; tries += 1) await new Promise((resolve) => setTimeout(resolve, 5));
  claude.answer = () => ({ data: smooth() });
  const second = await tidy();
  assert.equal((await until(cook, `/tidy/${second.id}`)).status, 'ready');
  assert.equal((await cook.send('GET', `/tidy/${first.id}`)).status, 404);
  assert.equal(db.prepare('SELECT count(*) FROM tidy_jobs').pluck().get(), 1);
  assert.equal(rows()[0]!.error, 'interrupted');
});

test('a job that keeps taking the server down is given up, old proposals go', async (t) => {
  const { cook, services, clock, db, claude, until } = await studio(t);
  await services.stop();
  const id = randomUUID();
  db.prepare("INSERT INTO tidy_jobs (id, user_id, status, input, attempts, created_at) VALUES (?, ?, 'waiting', ?, 2, ?)").run(id, cook.id, JSON.stringify(note()), new Date(clock.time).toISOString());
  services.start();
  assert.match((await until(cook, `/tidy/${id}`)).error, /mehrmals unterbrochen/);
  assert.equal(claude.requests.length, 0);
  clock.time += 6 * DAY;
  assert.equal(services.tidyJobs.cleanUp(), 0);
  clock.time += DAY;
  assert.equal(services.tidyJobs.cleanUp(), 1);
});
