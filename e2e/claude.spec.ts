import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { type Page, expect, test } from '@playwright/test';
import sharp from 'sharp';
import { admin } from '../playwright.config.ts';
import { expectUsable, login } from './helpers.ts';

const random = () => Math.random().toString(36).slice(2, 8);

async function createKey(page: Page, name: string) {
  await page.goto('/konto');
  await page.getByRole('link', { name: 'Mit Claude verbinden' }).click();
  await page.getByLabel('Name für den Schlüssel').fill(name);
  await page.getByRole('button', { name: 'Schlüssel erzeugen' }).click();
  return (await page.getByText(/^mundwerk_[\w-]{43}$/).textContent())!;
}

async function connect(baseURL: string, key: string) {
  const client = new Client({ name: 'e2e', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', baseURL), { requestInit: { headers: { Authorization: `Bearer ${key}` } } }));
  return async (name: string, args = {}) => {
    const result = await client.callTool({ name, arguments: args });
    const { text } = (result.content as { text: string }[])[0]!;
    expect(result.isError, text).not.toBe(true);
    return JSON.parse(text);
  };
}

test('create a key, let Claude save a recipe with a photo, revoke the key', async ({ page, context, baseURL }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const name = `Claude ${random()}`;
  const key = await createKey(page, name);
  await expectUsable(page);
  await page.getByRole('button', { name: 'Schlüssel kopieren' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(key);
  await page.getByRole('button', { name: 'Adresse kopieren' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${baseURL}/mcp`);
  const entry = page.getByRole('listitem').filter({ hasText: name });
  await expect(entry).toContainText('Noch nie benutzt');

  const call = await connect(baseURL!, key);
  // Exactly the command that Claude gets.
  const { curl } = await call('prepare_photo_upload');
  const folder = mkdtempSync(path.join(tmpdir(), 'mundwerk-e2e-'));
  await sharp({ create: { width: 1200, height: 900, channels: 3, background: '#c03020' } }).jpeg().toFile(path.join(folder, 'foto.jpg'));
  const { imageId } = JSON.parse(execFileSync('bash', ['-c', curl], { cwd: folder, encoding: 'utf8', env: { ...process.env, NO_PROXY: '*' } }));
  const title = `Chatsuppe ${random()}`;
  const { link } = await call('create_recipe', {
    title,
    basePortions: 4,
    ingredients: [{ amount: 2, unit: 'EL', name: 'Öl' }],
    steps: [{ text: 'Zwiebeln 5 Minuten anbraten.', imageId }],
  });
  await page.goto(link);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
  await expect(page.getByRole('img', { name: 'Foto zu Schritt 1' })).toHaveAttribute('src', new RegExp(imageId));

  await page.goto('/konto/claude');
  await expect(page.getByText(key)).toHaveCount(0);
  await expect(entry).toContainText('Zuletzt benutzt:');
  await page.getByRole('button', { name: `Schlüssel ${name} widerrufen` }).click();
  await expectUsable(page);
  await page.getByRole('alertdialog').getByRole('button', { name: 'Schlüssel widerrufen' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'ist widerrufen' })).toBeVisible();
  await expect(entry).toHaveCount(0);
  await expect(connect(baseURL!, key)).rejects.toThrow();
});

test('the link for photos leads to the right place in the editor, also after a login', async ({ page, context, baseURL }) => {
  const call = await connect(baseURL!, await createKey(page, `Claude ${random()}`));
  const { id, photoEditorLink } = await call('create_recipe', {
    title: `Fotosuppe ${random()}`,
    basePortions: 4,
    ingredients: Array.from({ length: 15 }, (_, index) => ({ amount: null, unit: 'g', name: `Zutat ${index}` })),
    steps: [{ text: 'Schneiden.' }, { text: 'Kochen.' }, { text: 'Essen.' }],
  });
  await page.goto(photoEditorLink);
  await expect(page.getByRole('button', { name: 'Titelbild auswählen' })).toBeFocused();

  const { photoEditorLink: stepLink } = await call('prepare_photo_upload', { recipeId: id, step: 2 });
  await context.clearCookies();
  await page.goto(stepLink);
  await login(page, admin.name, admin.password);
  const pick = page.getByRole('button', { name: 'Foto zu Schritt 2 hinzufügen' });
  await expect(pick).toBeFocused();
  await expect(pick).toBeInViewport({ ratio: 1 });
  // Nothing was changed, so leaving asks nothing.
  await page.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(page).toHaveURL(`/rezepte/${id}`);
});

test('the service worker keeps away from the addresses for Claude', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  expect(await page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  for (const [address, status] of [
    ['/mcp', 401],
    ['/mcp?x=1', 401],
    ['/mcp-upload/falsch', 404],
    ['/.well-known/oauth-protected-resource', 404],
    ['/.well-known/oauth-authorization-server/mcp', 404],
  ] as const) {
    const reply = (await page.goto(address))!;
    expect(reply.status(), address).toBe(status);
    expect(reply.fromServiceWorker(), address).toBe(false);
    expect(reply.headers()['content-type'], address).toContain('application/json');
  }
});
