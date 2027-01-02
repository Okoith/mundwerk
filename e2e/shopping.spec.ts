import { randomUUID } from 'node:crypto';
import { type Page, expect, test } from '@playwright/test';
import { becomeNewPerson, expectUsable } from './helpers.ts';

type Line = [amount: number | null, unit: string, name: string];

async function save(page: Page, baseURL: string, title: string, lines: Line[]): Promise<string> {
  const id = randomUUID();
  const ingredients = lines.map(([amount, unit, name]) => ({ amount, unit, name }));
  const recipe = { title, description: '', minutes: null, basePortions: 4, tags: [], coverImageId: null, ingredients, steps: [] };
  const response = await page.request.put(`/api/recipes/${id}`, { headers: { Origin: baseURL }, data: { baseVersion: null, recipe } });
  expect(response.status()).toBe(200);
  return id;
}

const heading = (page: Page) => page.getByRole('heading', { level: 1 });
const box = (page: Page, name: string | RegExp) => page.getByRole('checkbox', { name });
const basket = (page: Page) => page.getByRole('navigation').getByRole('link', { name: /^Einkauf/ });
const done = (page: Page) => page.getByRole('list', { name: 'Erledigt', exact: true }).getByRole('checkbox');

async function note(page: Page, text: string) {
  await page.getByLabel('Eigener Eintrag').fill(text);
  await page.getByRole('button', { name: 'Dazu' }).click();
  await expect(page.getByLabel('Eigener Eintrag')).toHaveValue('');
}

/** Lines change at once. This waits until the server knows it too. */
async function arrives(page: Page, action: () => Promise<void>) {
  const answer = page.waitForResponse('**/api/shopping/changes');
  await action();
  expect((await answer).status()).toBe(200);
}

/** The same phone, the app was closed in between. */
async function reopen(page: Page, path = '/einkauf'): Promise<Page> {
  // Writing to the phone takes a few milliseconds, nobody closes an app that fast.
  await page.waitForTimeout(200);
  const context = page.context();
  await page.close();
  const next = await context.newPage();
  await next.goto(path);
  return next;
}

test('recipes and own entries become one list in the order of the shop', async ({ page, baseURL }) => {
  await becomeNewPerson(page);
  const soup = await save(page, baseURL!, 'Mondsuppe', [[500, 'g', 'Kartoffeln'], [1, 'Stück', 'Zwiebel'], [2, 'EL', 'Mehl'], [null, 'g', 'Salz'], [1, 'l', 'Wasser']]);
  const cake = await save(page, baseURL!, 'Sternenkuchen', [[200, 'g', 'Mehl'], [2, 'Stück', 'Zwiebeln'], [1, 'Packung', 'Mondstaub']]);
  const empty = await save(page, baseURL!, 'Leere Idee', []);

  await page.goto('/einkauf');
  await expect(page.getByText('Noch steht nichts drauf')).toBeVisible();
  await expectUsable(page);
  await page.goto(`/rezepte/${empty}`);
  await expect(heading(page)).toHaveText('Leere Idee');
  await expect(page.getByRole('button', { name: 'Auf die Einkaufsliste' })).toHaveCount(0);

  await page.goto(`/rezepte/${soup}`);
  await page.getByRole('button', { name: 'Auf die Einkaufsliste' }).click();
  await expect(page.getByRole('link', { name: 'Steht auf deiner Einkaufsliste' })).toBeVisible();
  await expect(basket(page)).toHaveAccessibleName('Einkauf, 4 offen');
  // Two portions more: the same recipe, only more of it.
  for (let count = 0; count < 4; count += 1) await page.getByRole('button', { name: 'Eine Portion mehr' }).click({ force: true });
  await page.getByRole('button', { name: 'Einkaufsliste auf 8 Portionen ändern' }).click();
  await expect(page.getByRole('link', { name: 'Steht auf deiner Einkaufsliste' })).toBeVisible();
  await expectUsable(page);
  await page.goto(`/rezepte/${cake}`);
  await page.getByRole('button', { name: 'Auf die Einkaufsliste' }).click();
  await page.getByRole('link', { name: 'Steht auf deiner Einkaufsliste' }).click();

  await expect(page.getByRole('list', { name: 'Rezepte auf der Liste' }).getByRole('listitem')).toHaveText([/Mondsuppe\s*8 Portionen/, /Sternenkuchen\s*4 Portionen/]);
  await expect(box(page, 'Zwiebeln 4')).toBeVisible();
  await expect(box(page, 'Mehl 200 g + 4 EL')).toBeVisible();
  await expect(box(page, 'Kartoffeln 1 kg')).toBeVisible();
  await expect(box(page, 'Salz etwas')).toBeVisible();
  await expect(box(page, 'Wasser')).toHaveCount(0);

  // The suggestion helps with the name, the amount stays.
  await page.getByLabel('Eigener Eintrag').pressSequentially('3 Banan');
  await page.getByRole('option', { name: 'Banane', exact: true }).click();
  await expect(page.getByLabel('Eigener Eintrag')).toHaveValue(/^3 Banane/);
  await page.getByLabel('Eigener Eintrag').press('Enter');
  await expect(box(page, /^3 Banane/)).toBeVisible();
  await note(page, 'Spülmittel');
  await expect(page.getByRole('heading', { level: 2 })).toHaveText([/^Obst$/, /^Gemüse$/, /./, /./, /^Sonstiges$/]);
  await expect(page.getByText('Noch 7 von 7 Einträgen offen')).toBeVisible();
  await expectUsable(page);

  await box(page, 'Mehl 200 g + 4 EL').click();
  await expect(done(page)).toHaveCount(1);
  await expect(page.getByText('Noch 6 von 7 Einträgen offen')).toBeVisible();
  await expect(basket(page)).toHaveAccessibleName('Einkauf, 6 offen');
  await expectUsable(page);

  // Less is needed, so it stays ticked. More opens it again.
  await page.getByRole('button', { name: 'Mondsuppe von der Liste nehmen' }).click();
  await expect(box(page, 'Mehl 200 g')).toBeChecked();
  await page.goto(`/rezepte/${cake}`);
  await page.getByRole('button', { name: 'Eine Portion mehr' }).click({ force: true });
  await page.getByRole('button', { name: 'Einkaufsliste auf 5 Portionen ändern' }).click();
  await basket(page).click();
  await expect(box(page, 'Mehl 250 g')).not.toBeChecked();

  await arrives(page, () => page.getByRole('button', { name: 'Spülmittel löschen' }).click());
  await expect(box(page, 'Spülmittel')).toHaveCount(0);

  // In the trash means off the list.
  await page.request.delete(`/api/recipes/${cake}`, { headers: { Origin: baseURL! } });
  await page.reload();
  await expect(page.getByText('Noch 1 von 1 Einträgen offen')).toBeVisible();
  // Right after something has moved, taps do not count. Nobody is as fast as this test.
  await page.waitForTimeout(500);

  await page.getByRole('button', { name: 'Liste leeren' }).click();
  await page.getByRole('button', { name: 'Liste behalten' }).click();
  await expect(box(page, /^3 Banane/)).toBeVisible();
  await page.getByRole('button', { name: 'Liste leeren' }).click();
  await expectUsable(page);
  await page.getByRole('alertdialog').getByRole('button', { name: 'Liste leeren' }).click();
  await expect(page.getByText('Noch steht nichts drauf')).toBeVisible();
  await expect(basket(page)).toHaveAccessibleName('Einkauf');
});

test('without a network: tick, close the app, open it again, and it reaches the other phone later', async ({ page, browser, baseURL }) => {
  await becomeNewPerson(page);
  const soup = await save(page, baseURL!, 'Mondsuppe', [[500, 'g', 'Kartoffeln'], [1, 'Stück', 'Zwiebel'], [null, 'g', 'Salz']]);
  await page.goto(`/rezepte/${soup}`);
  await page.getByRole('button', { name: 'Auf die Einkaufsliste' }).click();
  await basket(page).click();
  await note(page, 'Spülmittel');
  await page.waitForTimeout(500);
  await arrives(page, () => note(page, 'Kerzen'));
  await expect(box(page, 'Kerzen')).toBeVisible();

  // A second phone with the same account.
  const other = await (await browser.newContext({ baseURL: baseURL!, viewport: page.viewportSize(), storageState: await page.context().storageState() })).newPage();
  await other.goto('/einkauf');
  await expect(other.getByRole('checkbox')).toHaveCount(5);

  await page.evaluate(() => navigator.serviceWorker.ready);
  const context = page.context();
  await context.setOffline(true);
  await box(page, 'Kartoffeln 500 g').click();
  await note(page, 'Streichhölzer');
  await page.getByRole('button', { name: 'Kerzen löschen' }).click();
  await expect(box(page, 'Kerzen')).toHaveCount(0);
  await expect(page.getByText(/Deine Änderungen sind auf diesem Handy gespeichert/)).toBeVisible();
  await expectUsable(page);

  // Closed and opened again, still in the basement of the shop.
  let phone = await reopen(page);
  await expect(heading(phone)).toHaveText('Einkaufsliste');
  await expect(box(phone, 'Kartoffeln 500 g')).toBeChecked();
  await expect(box(phone, 'Streichhölzer')).toBeVisible();
  await expect(box(phone, 'Kerzen')).toHaveCount(0);
  await box(phone, 'Zwiebel 1').click();
  await expect(done(phone)).toHaveCount(2);
  // What needs the server says so, and the way back to the list is short.
  await phone.getByRole('button', { name: 'Mondsuppe von der Liste nehmen' }).click();
  await expect(phone.getByRole('alert')).toContainText('Keine Verbindung');
  phone = await reopen(phone, '/');
  await expect(heading(phone)).toHaveText('Gerade keine Verbindung');
  await expectUsable(phone);
  await phone.getByRole('link', { name: 'Einkaufsliste öffnen' }).click();
  await expect(done(phone)).toHaveCount(2);

  // Meanwhile at home: another line, and one of the same.
  await box(other, 'Salz etwas').click();
  await note(other, 'Servietten');
  await box(other, 'Zwiebel 1').click();
  await expect(done(other)).toHaveCount(2);
  await other.waitForTimeout(500);
  await arrives(other, () => box(other, 'Zwiebel 1').click());
  await expect(done(other)).toHaveCount(1);

  await context.setOffline(false);
  await expect(box(phone, 'Servietten')).toBeVisible();
  const both = [/Kartoffeln/, /Salz/, /Zwiebel/];
  for (const name of both) await expect(box(phone, name)).toBeChecked();
  // Coming back to the app is enough.
  await other.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  // What arrived last counts for the onion, all other lines have both.
  for (const name of both) await expect(box(other, name)).toBeChecked();
  await expect(other.getByRole('checkbox')).toHaveCount(6);
  await expect(box(other, 'Streichhölzer')).toBeVisible();
  await expect(box(other, 'Kerzen')).toHaveCount(0);

  // Everything arrived, so nothing is sent a second time.
  let sent = 0;
  phone.on('request', (request) => (sent += request.url().endsWith('/shopping/changes') ? 1 : 0));
  await phone.reload();
  await expect(done(phone)).toHaveCount(3);
  await phone.waitForLoadState('networkidle');
  expect(sent).toBe(0);
  await other.context().close();
});

test('logging out warns about what has not arrived, and leaves nothing on the phone', async ({ page, context }) => {
  await becomeNewPerson(page);
  await page.goto('/einkauf');
  await arrives(page, () => note(page, 'Geheime Geschenke'));
  await expect(box(page, 'Geheime Geschenke')).toBeVisible();
  // Only the shopping list does not get through.
  await context.route('**/api/shopping/**', (route) => route.abort());
  await basket(page).click();
  await note(page, 'Noch ein Geschenk');
  await page.getByRole('navigation').getByRole('link', { name: 'Start' }).click();
  await page.getByRole('link', { name: 'Mein Konto' }).click();
  await page.getByRole('button', { name: 'Abmelden', exact: true }).click();
  await expect(page.getByText(/Eine Änderung an deiner Einkaufsliste ist noch nicht beim Server/)).toBeVisible();
  await expectUsable(page);
  await page.getByRole('button', { name: 'Angemeldet bleiben' }).click();
  await page.getByRole('button', { name: 'Abmelden', exact: true }).click();
  await page.getByRole('button', { name: 'Trotzdem abmelden' }).click();
  await expect(page.getByRole('button', { name: 'Anmelden' })).toBeVisible();
  const left = await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const opening = indexedDB.open('mundwerk-einkauf');
      opening.onsuccess = () => resolve(opening.result);
      opening.onerror = () => reject(opening.error);
    });
    const count = (store: string) =>
      new Promise<number>((resolve, reject) => {
        const counting = database.transaction(store).objectStore(store).count();
        counting.onsuccess = () => resolve(counting.result);
        counting.onerror = () => reject(counting.error);
      });
    return [await count('listen'), await count('aenderungen'), localStorage.getItem('mundwerk-konto')];
  });
  expect(left).toEqual([0, 0, null]);

  // Without a network the login page stays closed, and there is no list either.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.goto('/einkauf');
  await expect(heading(page)).toHaveText('Gerade keine Verbindung');
  await expect(page.getByRole('link', { name: 'Einkaufsliste öffnen' })).toHaveCount(0);
});
