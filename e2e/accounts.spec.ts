import { type Browser, type Page, expect, test } from '@playwright/test';
import { admin } from '../playwright.config.ts';

const newName = () => `Testkoch ${Math.random().toString(36).slice(2, 8)}`;

async function login(page: Page, name: string, password: string) {
  await page.getByLabel('Dein Name').fill(name);
  await page.getByLabel('Passwort', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Anmelden' }).click();
}

/** Another phone of the same size, without a login. */
async function otherPhone(browser: Browser, page: Page, baseURL: string) {
  const context = await browser.newContext({
    baseURL,
    viewport: page.viewportSize(),
    storageState: { cookies: [], origins: [] },
  });
  return context.newPage();
}

async function createUser(page: Page, name: string): Promise<string> {
  await page.goto('/verwaltung/benutzer/neu');
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByRole('button', { name: 'Konto anlegen' }).click();
  await expect(page.getByRole('heading', { name: `Startpasswort für ${name}` })).toBeVisible();
  return (await page.getByText(/^[a-z]{4}-[a-z]{4}-[a-z]{4}$/).textContent())!;
}

async function expectUsable(page: Page) {
  const problems = await page.evaluate(() => {
    const found: string[] = [];
    const main = document.querySelector('main')!;
    if (main.scrollWidth > main.clientWidth) found.push('scrolls sideways');
    for (const element of document.querySelectorAll('a, button, input')) {
      if (element.closest('[aria-hidden]')) continue;
      const { height, width } = element.getBoundingClientRect();
      if (height < 44 || width < 44) found.push(`too small: ${element.outerHTML.slice(0, 80)}`);
      if (element.matches('input') && parseFloat(getComputedStyle(element).fontSize) < 16) found.push('iPhone zooms in');
    }
    return found;
  });
  expect(problems, page.url()).toEqual([]);
}

test('create an account, first login, own password, log out', async ({ page, browser, baseURL }) => {
  const problems: string[] = [];
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));

  await page.goto('/');
  await page.getByRole('link', { name: 'Mein Konto' }).click();
  await expectUsable(page);
  await page.getByRole('link', { name: /Verwaltung/ }).click();
  await expectUsable(page);
  await page.getByRole('link', { name: /Benutzer/ }).click();
  await expect(page.getByRole('link', { name: new RegExp(admin.name) })).toContainText('Admin');
  await expectUsable(page);

  const name = newName();
  const startPassword = await createUser(page, name);
  await expectUsable(page);
  await page.getByRole('link', { name: 'Benutzer' }).click();
  await expect(page.getByRole('link', { name: new RegExp(name) })).toContainText('wartet auf erstes Login');
  expect(problems).toEqual([]);

  const phone = await otherPhone(browser, page, baseURL!);
  await phone.goto('/');
  await expect(phone.getByRole('navigation')).toHaveCount(0);
  await expectUsable(phone);
  await login(phone, name, startPassword);
  await expect(phone.getByRole('heading', { name: 'Leg dein Passwort fest' })).toBeVisible();
  await expectUsable(phone);
  await phone.getByLabel('Neues Passwort', { exact: true }).fill('pfannkuchen-1');
  await phone.getByLabel('Neues Passwort wiederholen', { exact: true }).fill('pfannkuchen-2');
  await phone.getByRole('button', { name: 'Passwort speichern' }).click();
  await expect(phone.getByRole('alert')).toContainText('verschieden');
  await phone.getByLabel('Neues Passwort wiederholen', { exact: true }).fill('pfannkuchen-1');
  await phone.getByRole('button', { name: 'Passwort speichern' }).click();

  await phone.getByRole('link', { name: 'Mein Konto' }).click();
  await expect(phone.getByRole('link', { name: /Verwaltung/ })).toHaveCount(0);
  await phone.goto('/verwaltung/benutzer');
  await expect(phone.getByRole('heading', { level: 1 })).toHaveText('Nichts gefunden');

  await phone.goto('/konto');
  await phone.getByRole('button', { name: 'Abmelden' }).click();
  await expect(phone.getByRole('button', { name: 'Anmelden' })).toBeVisible();
  await phone.goto('/konto');
  await login(phone, name, 'pfannkuchen-1');
  await expect(phone.getByRole('heading', { level: 1 })).toHaveText('Mein Konto');
  await phone.context().close();
});

test('an admin renames, locks, unlocks and resets an account', async ({ page, browser, baseURL }) => {
  const name = newName();
  const startPassword = await createUser(page, name);
  const phone = await otherPhone(browser, page, baseURL!);
  await phone.goto('/');
  await login(phone, name, startPassword);
  await expect(phone.getByRole('heading', { name: 'Leg dein Passwort fest' })).toBeVisible();

  await page.getByRole('link', { name: 'Benutzer' }).click();
  await page.getByRole('link', { name: new RegExp(name) }).click();
  await expectUsable(page);
  await page.getByLabel('Name', { exact: true }).fill(`${name} neu`);
  await page.getByRole('button', { name: 'Umbenennen' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${name} neu`);

  await page.getByRole('button', { name: 'Konto sperren' }).click();
  await page.getByRole('button', { name: 'Abbrechen' }).click();
  await page.getByRole('button', { name: 'Konto sperren' }).click();
  await expectUsable(page);
  await page.getByRole('alertdialog').getByRole('button', { name: 'Konto sperren' }).click();
  await expect(page.getByText('gesperrt', { exact: true })).toBeVisible();
  await phone.reload();
  await expect(phone.getByRole('button', { name: 'Anmelden' })).toBeVisible();

  await page.getByRole('button', { name: 'Konto entsperren' }).click();
  await page.getByRole('button', { name: 'Neues Startpasswort' }).click();
  await page.getByRole('button', { name: 'Startpasswort erzeugen' }).click();
  await expect(page.getByText(/^[a-z]{4}-[a-z]{4}-[a-z]{4}$/)).not.toHaveText(startPassword);

  await page.getByRole('button', { name: 'Zum Admin machen' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Zum Admin machen' }).click();
  await expect(page.getByRole('button', { name: 'Admin-Recht entziehen' })).toBeVisible();
  await page.getByRole('button', { name: 'Admin-Recht entziehen' }).click();
  await expect(page.getByRole('button', { name: 'Zum Admin machen' })).toBeVisible();
  await phone.context().close();
});

test('the own account offers nothing that would lock oneself out', async ({ page }) => {
  await page.goto('/verwaltung/benutzer');
  await page.getByRole('link', { name: new RegExp(admin.name) }).click();
  await expect(page.getByText('Das bist du.')).toBeVisible();
  await expect(page.getByRole('button', { name: /sperren|entziehen|Startpasswort/ })).toHaveCount(0);
});

test('change the own password', async ({ page, browser, baseURL }) => {
  const name = newName();
  const startPassword = await createUser(page, name);
  const phone = await otherPhone(browser, page, baseURL!);
  await phone.goto('/');
  await login(phone, name, startPassword);
  await phone.getByLabel('Neues Passwort', { exact: true }).fill('pfannkuchen-1');
  await phone.getByLabel('Neues Passwort wiederholen', { exact: true }).fill('pfannkuchen-1');
  await phone.getByRole('button', { name: 'Passwort speichern' }).click();
  await phone.getByRole('link', { name: 'Mein Konto' }).click();
  await phone.getByRole('link', { name: 'Passwort ändern' }).click();
  await expectUsable(phone);

  await phone.getByLabel('Bisheriges Passwort', { exact: true }).fill('falsches-passwort');
  await phone.getByLabel('Neues Passwort', { exact: true }).fill('pfannkuchen-2');
  await phone.getByLabel('Neues Passwort wiederholen', { exact: true }).fill('pfannkuchen-2');
  await phone.getByRole('button', { name: 'Passwort speichern' }).click();
  await expect(phone.getByRole('alert')).toContainText('bisherige Passwort stimmt nicht');
  await phone.getByLabel('Bisheriges Passwort', { exact: true }).fill('pfannkuchen-1');
  await phone.getByRole('button', { name: 'Passwort speichern' }).click();
  await expect(phone.getByRole('status')).toContainText('Dein neues Passwort gilt');
  await phone.context().close();
});

test('password managers can recognise the login', async ({ browser, page, baseURL }) => {
  const phone = await otherPhone(browser, page, baseURL!);
  await phone.goto('/');
  await expect(phone.locator('form input[autocomplete=username][name=username]')).toHaveCount(1);
  const password = phone.locator('form input[autocomplete=current-password][type=password]');
  await password.fill('sichtbar');
  await phone.getByRole('button', { name: 'Passwort anzeigen' }).click();
  await expect(phone.getByLabel('Passwort', { exact: true })).toHaveAttribute('type', 'text');
  await phone.context().close();
});

test('after an expired session the login leads back to the same page', async ({ page, context }) => {
  await page.goto('/verwaltung');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Verwaltung');
  await context.clearCookies();
  await page.getByRole('link', { name: /Benutzer/ }).click();
  await login(page, admin.name, admin.password);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Benutzer');
  await expect(page).toHaveURL('/verwaltung/benutzer');
});

test('without a network there is a notice instead of the login, and nothing from the API is kept', async ({
  page,
  context,
}) => {
  await page.goto('/verwaltung/benutzer');
  await expect(page.getByRole('link', { name: new RegExp(admin.name) })).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  const cached = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys()) {
      for (const entry of await (await caches.open(name)).keys()) urls.push(new URL(entry.url).pathname);
    }
    return urls;
  });
  expect(cached).toContain('/index.html');
  expect(cached.filter((path) => path.startsWith('/api'))).toEqual([]);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Gerade keine Verbindung');
  await expect(page.getByRole('button', { name: 'Anmelden' })).toHaveCount(0);
  await expectUsable(page);
  await context.setOffline(false);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Benutzer');
});
