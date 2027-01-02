import { type Page, expect, test } from '@playwright/test';
import { admin } from '../playwright.config.ts';
import { becomeNewPerson, expectUsable, login } from './helpers.ts';

const dot = (page: Page) => page.getByTestId('news-dot');
const button = (page: Page, isNew: boolean) => page.getByRole('link', { name: isNew ? 'Mein Konto, es gibt Neues' : 'Mein Konto', exact: true });
const entry = (page: Page, isNew: boolean) => page.getByRole('link', { name: isNew ? 'Neu in Mundwerk (noch nicht gelesen)' : 'Neu in Mundwerk', exact: true });

async function expectDots(page: Page, isNew: boolean) {
  await page.goto('/');
  await expect(button(page, isNew)).toBeVisible();
  await expect(dot(page)).toHaveCount(isNew ? 1 : 0);
  await expectUsable(page);
  await button(page, isNew).click();
  await expect(entry(page, isNew)).toBeVisible();
  await expect(dot(page)).toHaveCount(isNew ? 1 : 0);
  await expectUsable(page);
}

async function read(page: Page) {
  await entry(page, true).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Neu in Mundwerk');
}

const logInAs = async (page: Page, name: string, password: string) => {
  await page.getByRole('button', { name: 'Abmelden' }).click();
  await login(page, name, password);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Was kochen wir heute?');
};

/** What the device has kept about news, for the account that is logged in. */
const keep = (page: Page, version: string | null) =>
  page.evaluate((version) => {
    const key = `mundwerk:neuigkeiten:${JSON.parse(localStorage.getItem('mundwerk-konto')!).id}`;
    if (version === null) localStorage.removeItem(key);
    else localStorage.setItem(key, version);
  }, version);

test('nothing is new on a new device, and the page shows the last three updates', async ({ page }) => {
  await becomeNewPerson(page);
  await expectDots(page, false);
  await entry(page, false).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Neu in Mundwerk');
  await expect(page.getByRole('heading', { level: 2 })).toHaveCount(3);
  await expect(page.locator('main section section').first()).toContainText(/\d{1,2}\. [A-Z][a-zä]+ 20\d\dVersion \d+\.\d+\.\d+/);
  await expectUsable(page);
  await page.getByRole('link', { name: 'Mein Konto' }).click();
  await expect(page.getByRole('link', { name: /^Mitteilungen/ })).toContainText('Einkaufsliste');
});

test('whoever comes from 2.5.0 sees the dot until the page was open, and again with the next update', async ({ page, context }) => {
  await becomeNewPerson(page);
  // 2.5.0 kept who is logged in, and nothing else.
  await keep(page, null);
  await expectDots(page, true);
  // Seeing the dot is not reading.
  await expectDots(page, true);
  // The texts are part of the app and need no network.
  await context.setOffline(true);
  await entry(page, true).click();
  await expect(page.getByRole('heading', { level: 2 })).toHaveCount(3);
  await page.getByRole('link', { name: 'Mein Konto' }).click();
  await expect(entry(page, false)).toBeVisible();
  await context.setOffline(false);
  await expectDots(page, false);

  // The same as if an update had come after the one that was read about.
  await keep(page, '2.4.0');
  await expectDots(page, true);
  await read(page);
  await expectDots(page, false);
});

test('two accounts on one device each have their own dot', async ({ page }) => {
  const anna = await becomeNewPerson(page);
  await keep(page, null);
  await expectDots(page, true);
  // Anna logs out without having read it. For the admin this device is new.
  await logInAs(page, admin.name, admin.password);
  await expectDots(page, false);
  await logInAs(page, anna, 'kochen-macht-spass');
  await expectDots(page, true);
  await read(page);
  await expectDots(page, false);
});

test('where the browser may not keep anything, there is no dot and the page works', async ({ page }) => {
  await page.addInitScript(() => {
    for (const name of ['getItem', 'setItem', 'removeItem'] as const)
      Storage.prototype[name] = () => {
        throw new DOMException('Denied', 'SecurityError');
      };
  });
  await becomeNewPerson(page);
  await expectDots(page, false);
  await entry(page, false).click();
  await expect(page.getByRole('heading', { level: 2 })).toHaveCount(3);
  await expectDots(page, false);
});
