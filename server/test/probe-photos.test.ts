import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { type TestContext, test } from 'node:test';
import Database from 'better-sqlite3';
import sharp from 'sharp';
import { dbPath } from '../src/paths.ts';
import { PAGE, fakeClaude, pageRecipe } from './claude-helpers.ts';
import { tempDir } from './helpers.ts';

async function trial(t: TestContext, photos: string[], ...more: string[]) {
  const claude = await fakeClaude(t);
  claude.answer = (_request, count) => ({ data: more.length > 0 && count === 1 ? { pages: [PAGE], recipes: ['Mondfladen', 'Sternsuppe'] } : pageRecipe() });
  const [dataDir, folder] = [tempDir(t), tempDir(t)];
  for (const name of photos) await sharp({ create: { width: 60, height: 80, channels: 3, background: 'red' } }).jpeg().toFile(path.join(folder, name));
  const output = await new Promise<string>((resolve) => {
    const env = { ...process.env, DATA_DIR: dataDir, ANTHROPIC_BASE_URL: claude.options.baseURL, ANTHROPIC_API_KEY: 'test' };
    execFile(process.execPath, [path.join(import.meta.dirname, '../src/probe-photos.ts'), folder, ...more], { env }, (_error, stdout, stderr) => resolve(stdout + stderr));
  });
  const db = new Database(dbPath(dataDir));
  t.after(() => db.close());
  const count = (table: string) => db.prepare(`SELECT count(*) FROM ${table}`).pluck().get();
  return { claude, output, folder, saved: [count('recipes'), count('drafts')], usage: db.prepare('SELECT purpose FROM ai_usage').pluck().all() };
}

test('the trial by hand reads a folder, shows everything and saves no recipe', async (t) => {
  const { claude, output, folder, saved, usage } = await trial(t, ['seite10.jpg', 'seite2.jpg']);
  for (const text of ['Abschrift', '2 cups Buttermilch', 'Mondmehl', 'Token hinein', '$', ' s', 'Es wurde kein Rezept gespeichert']) assert.ok(output.includes(text), `${text}\n${output}`);
  assert.ok(output.indexOf('seite2.jpg') < output.indexOf('seite10.jpg'));
  assert.equal(claude.requests[0]!.images.length, 2);
  assert.deepEqual([saved, usage], [[0, 0], ['trial']]);
  assert.deepEqual(fs.readdirSync(folder).sort(), ['seite10.jpg', 'seite2.jpg']);
});

test('the trial by hand takes the name of one of several recipes', async (t) => {
  const { claude, output } = await trial(t, ['a.jpg'], 'mondfladen');
  assert.match(output, /Mehrere Rezepte gefunden: Mondfladen, Sternsuppe/);
  assert.deepEqual(claude.requests.map(({ images }) => images.length), [1, 0]);
});

test('the trial by hand costs nothing without photos', async (t) => {
  const { claude, output } = await trial(t, []);
  assert.match(output, /liegen 0 Dateien/);
  assert.equal(claude.requests.length, 0);
});
