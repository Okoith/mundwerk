import { type Browser, type Page, devices, expect, test } from '@playwright/test';
import { admin } from '../playwright.config.ts';
import { expectUsable } from './helpers.ts';

const card = (page: Page) => page.getByRole('region', { name: 'Mundwerk als App' });
const entry = (page: Page) => page.getByRole('link', { name: 'Zum Home-Bildschirm hinzufügen' });
const heading = (page: Page) => page.getByRole('heading', { level: 1 });

/** The same size as the project, but with the name of another browser. */
async function open(browser: Browser, page: Page, baseURL: string, userAgent: string, path = '/konto/installieren') {
  const context = await browser.newContext({ baseURL, viewport: page.viewportSize(), storageState: admin.state, userAgent, hasTouch: true, locale: 'de-DE' });
  const phone = await context.newPage();
  // Emulated screens have a single one, those of Apple have five.
  await phone.addInitScript(() => Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 }));
  await phone.goto(path);
  return phone;
}

/** What Chrome does on Android. Headless it never does so on its own. */
const offer = (page: Page) =>
  page.evaluate(() => {
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt: async () => {
        document.title = 'asked';
        return { outcome: 'accepted' };
      },
    });
    return !window.dispatchEvent(event);
  });

const iphone = devices['iPhone 15'].userAgent;
const ipad = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';
const android = devices['Pixel 7'].userAgent;

test('the card can be closed for good, the way in the account stays', async ({ page }) => {
  await page.goto('/');
  await expect(card(page)).toBeVisible();
  await expectUsable(page);
  await card(page).getByRole('button', { name: 'Hinweis ausblenden' }).click();
  await expect(card(page)).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('link', { name: 'Mein Konto' })).toBeVisible();
  await expect(card(page)).toHaveCount(0);
  await page.goto('/konto');
  await entry(page).click();
  await expect(heading(page)).toHaveText('Zum Home-Bildschirm hinzufügen');
});

test('where the browser has a dialog, the button opens it, also when it was offered long before', async ({ page }) => {
  await page.goto('/konto');
  await expect(entry(page)).toBeVisible();
  // Our button takes the place of the browser's own banner.
  expect(await offer(page)).toBe(true);
  await page.getByRole('navigation').getByRole('link', { name: 'Start' }).click();
  await card(page).getByRole('button', { name: 'Installieren' }).click();
  await expect(page).toHaveTitle('asked');
  await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
  await expect(card(page)).toHaveCount(0);
});

test('an iPhone and an iPad get the steps in the words of Apple', async ({ page, browser, baseURL }) => {
  const phone = await open(browser, page, baseURL!, iphone);
  const steps = phone.getByRole('main').getByRole('listitem');
  await expect(steps).toHaveCount(4);
  for (const [index, text] of ['„Teilen“', '„Zu Home-Bildschirm hinzufügen“', '„Als Web-App öffnen“', '„Hinzufügen“'].entries()) await expect(steps.nth(index)).toContainText(text);
  await expect(phone.getByText('meldest du dich einmal neu an')).toBeVisible();
  await expectUsable(phone);
  const tablet = await open(browser, page, baseURL!, ipad);
  await expect(tablet.getByRole('main').getByRole('listitem').nth(1)).toContainText(/„Mehr anzeigen“ und dann auf\s+„Zum Home-Bildschirm“/);
  await Promise.all([phone.context().close(), tablet.context().close()]);
});

test('without a dialog Android gets the way through the menu', async ({ page, browser, baseURL }) => {
  const phone = await open(browser, page, baseURL!, android);
  await expect(phone.getByRole('main').getByRole('listitem').nth(1)).toContainText('„Installieren und Verknüpfung erstellen“');
  await expectUsable(phone);
  await phone.context().close();
});

test('inside of another app there is only the address to take along', async ({ page, browser, baseURL }) => {
  for (const [userAgent, target] of [
    [iphone.replace(/Version.*/, 'Mobile/15E148 Instagram 400.0'), 'Safari'],
    [android.replace('Pixel 7', 'Pixel 7; wv'), 'Chrome'],
  ] as const) {
    const phone = await open(browser, page, baseURL!, userAgent);
    await expect(phone.getByText(`Öffne diese Seite in ${target}.`)).toBeVisible();
    await expect(phone.getByRole('button', { name: 'Adresse kopieren' })).toBeVisible();
    await expect(phone.getByRole('main').getByRole('listitem')).toHaveCount(0);
    await expectUsable(phone);
    await phone.context().close();
  }
});

test('the installed app says nothing about it', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Mein Konto' })).toBeVisible();
  await expect(card(page)).toHaveCount(0);
  await page.goto('/konto');
  await expect(page.getByRole('link', { name: 'Passwort ändern' })).toBeVisible();
  await expect(entry(page)).toHaveCount(0);
});
