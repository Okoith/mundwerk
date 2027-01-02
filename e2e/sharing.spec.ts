import { randomUUID } from 'node:crypto';
import { type Browser, type Page, expect, test } from '@playwright/test';
import { admin } from '../playwright.config.ts';
import { becomeNewPerson, expectUsable } from './helpers.ts';

const heading = (page: Page) => page.getByRole('heading', { level: 1 });
const box = (page: Page, name: string | RegExp) => page.getByRole('checkbox', { name });
const people = (page: Page, title: string) => page.getByRole('list', { name: title, exact: true }).getByRole('listitem');

/** A second person with a phone of the same size. */
async function secondPerson(browser: Browser, page: Page, baseURL: string) {
  const context = await browser.newContext({ baseURL, viewport: page.viewportSize(), storageState: admin.state, hasTouch: true, isMobile: true });
  const phone = await context.newPage();
  return { phone, name: await becomeNewPerson(phone) };
}

async function note(page: Page, text: string) {
  const answer = page.waitForResponse('**/api/shopping/changes');
  await page.getByLabel('Eigener Eintrag').fill(text);
  await page.getByRole('button', { name: 'Dazu', exact: true }).click();
  expect((await answer).status()).toBe(200);
}

/** Without the taps, for what comes after. */
async function share(from: Page, to: Page, toName: string, baseURL: string) {
  const headers = { Origin: baseURL };
  const everyone = (await (await from.request.get('/api/shopping/people')).json()) as { id: string; name: string }[];
  await from.request.post('/api/shopping/invites', { headers, data: { userId: everyone.find(({ name }) => name === toName)!.id } });
  const { sharing } = await (await to.request.get('/api/shopping')).json();
  expect((await to.request.post(`/api/shopping/invites/${sharing.invitations[0].id}/accept`, { headers })).status()).toBe(200);
}

async function saveRecipe(page: Page, baseURL: string, title: string, names: string[]) {
  const id = randomUUID();
  const recipe = { title, description: '', minutes: null, basePortions: 4, tags: [], coverImageId: null, ingredients: names.map((name) => ({ amount: 100, unit: 'g', name })), steps: [] };
  expect((await page.request.put(`/api/recipes/${id}`, { headers: { Origin: baseURL }, data: { baseVersion: null, recipe } })).status()).toBe(200);
  return id;
}

test('ask, withdraw, ask again, say yes, shop together and stop again', async ({ page: anna, browser, baseURL }) => {
  const annaName = await becomeNewPerson(anna);
  const { phone: ben, name: benName } = await secondPerson(browser, anna, baseURL!);
  await anna.goto('/einkauf');
  await note(anna, 'Milch');
  await ben.goto('/einkauf');
  await note(ben, 'Brot');

  await anna.getByRole('link', { name: 'Gemeinsam einkaufen' }).click();
  await expect(heading(anna)).toHaveText('Gemeinsam einkaufen');
  await expect(anna.getByRole('button', { name: `${annaName} einladen` })).toHaveCount(0);
  await expectUsable(anna);
  await anna.getByRole('button', { name: `${benName} einladen` }).click();
  await expect(people(anna, 'Eingeladen, noch ohne Antwort')).toHaveText([new RegExp(benName)]);
  await expect(anna.getByRole('button', { name: `${benName} einladen` })).toHaveCount(0);
  await expectUsable(anna);

  const invitation = ben.getByRole('region', { name: `Einladung von ${annaName}` });
  await ben.goto('/');
  await expect(invitation).toBeVisible();
  await expectUsable(ben);
  await anna.getByRole('button', { name: `Einladung an ${benName} zurückziehen` }).click();
  await expect(anna.getByRole('button', { name: `${benName} einladen` })).toBeVisible();
  // Too late. The app says so, and the invitation disappears.
  await invitation.getByRole('button', { name: 'Annehmen' }).click();
  await expect(invitation).toHaveCount(0);

  await anna.getByRole('button', { name: `${benName} einladen` }).click();
  await expect(people(anna, 'Eingeladen, noch ohne Antwort')).toHaveCount(1);
  await ben.goto('/einkauf');
  await expect(invitation).toContainText('sehen und ändern alle alles');
  await expect(box(ben, 'Milch')).toHaveCount(0);
  await expectUsable(ben);
  await invitation.getByRole('button', { name: 'Annehmen' }).click();
  await expect(box(ben, 'Milch')).toBeVisible();
  await expect(box(ben, 'Brot')).toBeVisible();
  await expect(ben.getByRole('link', { name: `Gemeinsam mit ${annaName}` })).toBeVisible();
  await expect(invitation).toHaveCount(0);

  const ticked = ben.waitForResponse('**/api/shopping/changes');
  await box(ben, 'Milch').click();
  await ticked;
  await expect(ben.getByRole('list', { name: 'Erledigt' })).toHaveText('Milch');
  await anna.goto('/einkauf');
  // Who it was is said to the other one.
  await expect(anna.getByRole('list', { name: 'Erledigt' })).toHaveText(`Milch${benName}`);
  await expectUsable(anna);
  await anna.getByRole('button', { name: 'Liste leeren' }).click();
  await expect(anna.getByRole('alertdialog')).toContainText(`auch für ${benName}`);
  await anna.getByRole('button', { name: 'Liste behalten' }).click();

  await ben.getByRole('link', { name: `Gemeinsam mit ${annaName}` }).click();
  await expect(people(ben, 'Wer dabei ist')).toHaveText(['Du', annaName]);
  await ben.getByRole('button', { name: 'Teilen beenden' }).click();
  await expectUsable(ben);
  await ben.getByRole('button', { name: 'Weiter teilen' }).click();
  await ben.getByRole('button', { name: 'Teilen beenden' }).click();
  await ben.getByRole('alertdialog').getByRole('button', { name: 'Teilen beenden' }).click();
  await expect(people(ben, 'Wer dabei ist')).toHaveCount(0);
  await ben.getByRole('link', { name: 'Einkaufsliste' }).first().click();
  await expect(box(ben, 'Milch')).toBeChecked();
  await expect(ben.getByRole('link', { name: 'Gemeinsam einkaufen' })).toBeVisible();
  await note(ben, 'Nur für mich');
  await anna.reload();
  await expect(box(anna, 'Brot')).toBeVisible();
  await expect(anna.getByRole('link', { name: 'Gemeinsam einkaufen' })).toBeVisible();
  await expect(box(anna, 'Nur für mich')).toHaveCount(0);
  await ben.context().close();
});

test('whoever shares already is told what to do first', async ({ page: anna, browser, baseURL }) => {
  await becomeNewPerson(anna);
  const { phone: ben, name: benName } = await secondPerson(browser, anna, baseURL!);
  const { phone: cleo, name: cleoName } = await secondPerson(browser, anna, baseURL!);
  await share(anna, ben, benName, baseURL!);
  await cleo.goto('/einkauf/gemeinsam');
  await cleo.getByRole('button', { name: `${benName} einladen` }).click();
  await expect(people(cleo, 'Eingeladen, noch ohne Antwort')).toHaveCount(1);
  await ben.goto('/');
  const invitation = ben.getByRole('region', { name: `Einladung von ${cleoName}` });
  await invitation.getByRole('button', { name: 'Annehmen' }).click();
  await expect(invitation.getByRole('alert')).toContainText('Tippe dort erst auf „Teilen beenden“');
  await expectUsable(ben);
  await invitation.getByRole('button', { name: 'Ablehnen' }).click();
  await expect(invitation).toHaveCount(0);
  await cleo.reload();
  await expect(cleo.getByRole('button', { name: `${benName} einladen` })).toBeVisible();
  for (const phone of [ben, cleo]) await phone.context().close();
});
