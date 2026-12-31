import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { type Page, test as base, expect } from '@playwright/test';
import express from 'express';
import { versions } from '../playwright.config.ts';
import { expectUsable } from './helpers.ts';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));

interface Server {
  url: string;
  deploy(commit: string): void;
  /** What happens to the files of a new version: delivered, held back or broken. */
  files: 'ok' | 'hold' | 'broken';
  /** Cuts every connection. Playwright's offline mode does not reach the search for updates. */
  reachable: boolean;
  /** Delivers what was held back. */
  release(): void;
}

/** Serves one of the two versions and passes everything else on to the real app. */
const test = base.extend<{ server: Server }>({
  server: async ({ baseURL }, use) => {
    let current = versions.old;
    const held: (() => void)[] = [];
    const app = express();
    app.use((req, _res, next) => (server.reachable ? next() : req.socket.destroy()));
    app.use('/api', express.raw({ type: () => true }), async (req, res) => {
      const reply = await fetch(`${baseURL}/api${req.url}`, {
        method: req.method,
        headers: { Origin: baseURL!, Cookie: req.headers.cookie ?? '', 'Content-Type': req.headers['content-type'] ?? '' },
        body: req.method === 'GET' ? undefined : new Uint8Array(req.body),
      });
      res.status(reply.status).type('json').send(Buffer.from(await reply.arrayBuffer()));
    });
    app.use('/assets', (_req, res, next) => {
      if (server.files === 'ok') next();
      else if (server.files === 'broken') res.status(502).end();
      else held.push(next);
    });
    app.use((req, res, next) => express.static(versions.dir(current), { cacheControl: false })(req, res, next));
    app.use((_req, res) => res.sendFile('index.html', { root: versions.dir(current) }));
    const listener = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => listener.once('listening', resolve));
    const server: Server = {
      url: `http://127.0.0.1:${(listener.address() as AddressInfo).port}`,
      deploy: (commit) => (current = commit),
      files: 'ok',
      reachable: true,
      release() {
        server.files = 'ok';
        for (const next of held.splice(0)) next();
      },
    };
    await use(server);
    listener.closeAllConnections();
    listener.close();
  },
});

const shown = (page: Page) => page.getByRole('region', { name: 'Version', exact: true });
const search = (page: Page) => page.getByRole('button', { name: 'Nach Update suchen' });
const notice = (page: Page) => page.getByRole('heading', { name: 'Neue Version da' });
const old = `Version ${version} (${versions.old})`;
const updated = `Version ${version} (${versions.new})`;

/** Opens the old version the way a phone has it: installed and served from its own memory. */
async function openOld(page: Page, server: Server, path = '/konto') {
  await page.goto(`${server.url}/konto`);
  await expect(shown(page)).toContainText(old);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state)).toBe('activated');
  await page.goto(server.url + path);
  expect(await page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
}

/** Notices every reload. */
async function countLoads(page: Page) {
  let loads = 0;
  page.on('load', () => (loads += 1));
  return () => loads;
}

test('search, load and restart, with the login and unsaved input kept', async ({ page, server }) => {
  await openOld(page, server, '/neu/schreiben');
  await page.getByLabel('Gericht', { exact: true }).fill('Halbfertige Suppe');
  await page.goto(`${server.url}/konto`);
  await expect(shown(page)).toContainText(old);
  await expectUsable(page);
  server.deploy(versions.new);
  const loads = await countLoads(page);
  await search(page).dblclick();
  await expect(shown(page)).toContainText(updated);
  await expect(page.getByText('Angemeldet als')).toBeVisible();
  expect(loads()).toBe(1);

  await search(page).click();
  await expect(shown(page).getByRole('status')).toHaveText('Du hast die neueste Version.');
  await page.goto(`${server.url}/neu`);
  await page.getByRole('link', { name: 'Angefangenes Rezept weiterschreiben' }).click();
  await expect(page.getByLabel('Gericht', { exact: true })).toHaveValue('Halbfertige Suppe');
});

test('a plain reload keeps the old version, which is why there is a button', async ({ page, server }) => {
  await openOld(page, server);
  server.deploy(versions.new);
  await page.reload();
  await expect(shown(page)).toContainText(old);
  await page.goto(server.url);
  await expect(notice(page)).toBeVisible();
  await page.goto(`${server.url}/konto`);
  await expect(shown(page)).toContainText(old);
  await page.getByRole('button', { name: 'Neue Version laden' }).click();
  await expect(shown(page)).toContainText(updated);
});

test('without a new version it says so', async ({ page, server }) => {
  await openOld(page, server);
  const loads = await countLoads(page);
  await search(page).click();
  await expect(shown(page).getByRole('status')).toHaveText('Du hast die neueste Version.');
  await expectUsable(page);
  expect(loads()).toBe(0);
});

test('without a network it says so and can be tried again', async ({ page, server }) => {
  await openOld(page, server);
  // Without the session there is nothing to see but "no connection".
  await expect(search(page)).toBeVisible();
  server.reachable = false;
  await search(page).click();
  await expect(shown(page).getByRole('status')).toContainText('Keine Verbindung');
  await expect(search(page)).toBeEnabled();
  server.reachable = true;
  server.deploy(versions.new);
  await shown(page).getByRole('button').click();
  await expect(shown(page)).toContainText(updated);
});

test('a broken download is reported and the old version keeps working', async ({ page, server }) => {
  await openOld(page, server);
  server.deploy(versions.new);
  server.files = 'broken';
  await search(page).click();
  await expect(shown(page).getByRole('status')).toContainText('Das Update hat nicht geklappt');
  await page.reload();
  await expect(shown(page)).toContainText(old);
  server.files = 'ok';
  await shown(page).getByRole('button').click();
  await expect(shown(page)).toContainText(updated);
});

test('a download that hangs does not block the app', async ({ page, server }) => {
  await page.clock.install();
  await openOld(page, server);
  server.deploy(versions.new);
  server.files = 'hold';
  await search(page).click();
  await expect(shown(page).getByRole('status')).toHaveText('Die neue Version wird geladen …');
  await expect(search(page)).toBeDisabled();
  await page.clock.fastForward(61_000);
  await expect(shown(page).getByRole('status')).toContainText('Das dauert gerade zu lange');
  await expect(search(page)).toBeEnabled();
  await page.getByRole('link', { name: 'Neu', exact: true }).click();
  await page.getByRole('link', { name: 'Lieber selbst schreiben' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Neues Rezept');
});

test('coming back finds a new version, at most once an hour, and nothing reloads by itself', async ({ page, server }) => {
  await page.clock.install();
  await openOld(page, server, '/');
  await page.evaluate(() => {
    const update = ServiceWorkerRegistration.prototype.update;
    Object.assign(window, { searches: 0 });
    ServiceWorkerRegistration.prototype.update = function () {
      (window as unknown as { searches: number }).searches += 1;
      return update.call(this);
    };
  });
  const count = () => page.evaluate(() => (window as unknown as { searches: number }).searches);
  const comeBack = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const loads = await countLoads(page);
  server.deploy(versions.new);

  await page.clock.fastForward('59:00');
  await comeBack();
  expect(await count()).toBe(0);
  await page.clock.fastForward('02:00');
  await page.getByRole('link', { name: 'Neu', exact: true }).click();
  await page.getByRole('link', { name: 'Lieber selbst schreiben' }).click();
  await comeBack();
  await comeBack();
  expect(await count()).toBe(1);
  await expect.poll(() => page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration())?.waiting))).toBe(true);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Neues Rezept');
  await expect(notice(page)).toHaveCount(0);

  await page.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(notice(page)).toBeVisible();
  await expectUsable(page);
  expect(loads()).toBe(0);
  await page.getByRole('button', { name: 'Jetzt laden' }).click();
  await expect.poll(loads).toBe(1);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
  await page.getByRole('link', { name: 'Mein Konto' }).click();
  await expect(shown(page)).toContainText(updated);
});

test('whoever leaves the page during the download is not interrupted', async ({ page, server }) => {
  await openOld(page, server);
  const loads = await countLoads(page);
  server.deploy(versions.new);
  server.files = 'hold';
  await search(page).click();
  await expect(shown(page).getByRole('status')).toHaveText('Die neue Version wird geladen …');
  await page.getByRole('link', { name: 'Neu', exact: true }).click();
  await page.getByRole('link', { name: 'Lieber selbst schreiben' }).click();
  await page.getByLabel('Gericht', { exact: true }).fill('Mitten im Tippen');
  server.release();
  await expect.poll(() => page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration())?.waiting))).toBe(true);
  await page.waitForTimeout(200);
  await expect(page.getByLabel('Gericht', { exact: true })).toHaveValue('Mitten im Tippen');
  expect(loads()).toBe(0);
});
