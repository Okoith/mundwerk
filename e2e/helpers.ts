import { type Browser, type Page, expect } from '@playwright/test';

export const newName = () => `Testkoch ${Math.random().toString(36).slice(2, 8)}`;

export async function login(page: Page, name: string, password: string) {
  await page.getByLabel('Dein Name').fill(name);
  await page.getByLabel('Passwort', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Anmelden' }).click();
}

/** Another phone of the same size, without a login. */
export async function otherPhone(browser: Browser, page: Page, baseURL: string) {
  const context = await browser.newContext({
    baseURL,
    viewport: page.viewportSize(),
    storageState: { cookies: [], origins: [] },
  });
  return context.newPage();
}

export async function createUser(page: Page, name: string): Promise<string> {
  await page.goto('/verwaltung/benutzer/neu');
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByRole('button', { name: 'Konto anlegen' }).click();
  await expect(page.getByRole('heading', { name: `Startpasswort für ${name}` })).toBeVisible();
  return (await page.getByText(/^[a-z]{4}-[a-z]{4}-[a-z]{4}$/).textContent())!;
}

export async function expectUsable(page: Page) {
  const problems = await page.evaluate(() => {
    const found: string[] = [];
    const main = document.querySelector('main')!;
    if (document.documentElement.scrollHeight > innerHeight) found.push('the whole page scrolls');
    if (main.scrollWidth > main.clientWidth) found.push('scrolls sideways');
    for (const element of document.querySelectorAll('a, button, input, select, textarea')) {
      if (element.closest('[aria-hidden]')) continue;
      const { height, width } = element.getBoundingClientRect();
      if (height < 44 || width < 44) found.push(`too small: ${element.outerHTML.slice(0, 80)}`);
      if (element.matches('input, select, textarea') && parseFloat(getComputedStyle(element).fontSize) < 16) found.push('iPhone zooms in');
    }
    return found;
  });
  expect(problems, page.url()).toEqual([]);
}

/** Logs in with an account that nobody else uses. Returns its name. */
export async function becomeNewPerson(page: Page): Promise<string> {
  const name = newName();
  const password = await createUser(page, name);
  await page.context().clearCookies();
  await page.goto('/');
  await login(page, name, password);
  await page.getByLabel('Neues Passwort', { exact: true }).fill('kochen-macht-spass');
  await page.getByLabel('Neues Passwort wiederholen', { exact: true }).fill('kochen-macht-spass');
  await page.getByRole('button', { name: 'Passwort speichern' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Was kochen wir heute?');
  return name;
}
