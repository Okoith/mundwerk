import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';
import { createApp } from '../src/app.ts';
import { config } from '../src/config.ts';
import { openDatabase } from '../src/db.ts';
import { testServices } from './api-helpers.ts';
import { tempDir, writeFiles } from './helpers.ts';

async function start(t: TestContext) {
  const dataDir = tempDir(t);
  const { db } = openDatabase(dataDir, config.migrationsDir);
  const clientDir = writeFiles(tempDir(t), {
    'index.html': '<title>Mundwerk</title>',
    'sw.js': '// service worker',
    'assets/app-abc123.js': '// app',
  });
  const server = createApp({ db, dataDir, clientDir, origin: 'https://mundwerk.test', services: testServices({ db, dataDir }) }).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
    db.close();
  });
  const { port } = server.address() as AddressInfo;
  return { db, get: (path: string) => fetch(`http://127.0.0.1:${port}${path}`) };
}

test('health is green while the database answers, and red when it does not', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { db, get } = await start(t);
  const healthy = await get('/api/health');
  assert.equal(healthy.status, 200);
  assert.equal(healthy.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await healthy.json(), { status: 'ok' });

  db.close();
  assert.equal((await get('/api/health')).status, 503);
});

test('every kind of response carries a policy without external or inline sources', async (t) => {
  const { get } = await start(t);
  for (const path of ['/', '/api/health', '/api/missing', '/missing.js']) {
    const response = await get(path);
    const policy = response.headers.get('content-security-policy') ?? '';
    assert.match(policy, /default-src 'none'/, path);
    assert.doesNotMatch(policy, /unsafe|https?:|\*|data:/, path);
    assert.equal(response.headers.get('x-powered-by'), null);
  }
});

test('client routes get the app, unknown files a 404 and API routes never HTML', async (t) => {
  const { get } = await start(t);
  for (const path of ['/', '/einkauf']) {
    const response = await get(path);
    assert.equal(response.status, 200, path);
    assert.match(await response.text(), /Mundwerk/);
  }
  assert.equal((await get('/assets/old.js')).status, 404);
  const api = await get('/api/missing');
  assert.equal(api.status, 401);
  assert.match(api.headers.get('content-type') ?? '', /json/);
});

test('only hashed files are cached for long', async (t) => {
  const { get } = await start(t);
  assert.match((await get('/assets/app-abc123.js')).headers.get('cache-control') ?? '', /immutable/);
  for (const path of ['/', '/einkauf', '/sw.js']) {
    assert.equal((await get(path)).headers.get('cache-control'), 'no-cache', path);
  }
});
