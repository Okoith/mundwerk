import { type Page, expect, test } from '@playwright/test';
import { becomeNewPerson, expectUsable, otherPhone } from './helpers.ts';

const title = (page: Page) => page.getByRole('heading', { level: 1 });
const toggle = (page: Page) => page.getByRole('checkbox', { name: /Bilder automatisch malen/ });

async function write(page: Page, name: string) {
  await page.goto('/neu/schreiben');
  await page.getByLabel('Gericht', { exact: true }).fill(name);
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(title(page)).toHaveText(name);
}

async function expectUsableEverywhere(page: Page) {
  for (const viewport of [{ width: 320, height: 568 }, { width: 844, height: 390 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    await expectUsable(page);
  }
}

test('a recipe without a photo gets a painted picture once an admin wants that', async ({ page, browser, baseURL }, { project }) => {
  // There is only one switch for all, the projects would turn it off for each other.
  test.skip(project.name !== 'hochkant');
  // The recipes of all other tests are painted first.
  test.slow();
  const name = `Lasagne ${Math.random().toString(36).slice(2, 8)}`;
  await write(page, name);
  const address = page.url();
  await expect(page.getByText(/gemalt/)).toHaveCount(0);

  await page.goto('/verwaltung');
  await page.getByRole('link', { name: /^Bilder/ }).click();
  await expect(toggle(page)).not.toBeChecked();
  await toggle(page).click();
  await expect(toggle(page)).toBeChecked();
  await expectUsableEverywhere(page);

  await write(page, `${name} Zwei`);
  await expect(page.getByText('Bild wird gerade gemalt')).toBeVisible();
  await expectUsableEverywhere(page);
  await page.goto('/');
  await expect(page.getByRole('link', { name: `${name} Zwei` }).getByText('Bild wird gerade gemalt')).toBeVisible();
  // Nobody has to reload anything.
  await expect(page.getByRole('link', { name: `${name} Zwei` }).getByText('gemalt')).toHaveCount(0, { timeout: 30_000 });
  await page.goto(address);
  const picture = page.getByRole('img', { name: `Gemaltes Bild von ${name}` });
  await expect(picture).toBeVisible({ timeout: 60_000 });
  await expectUsableEverywhere(page);

  await page.goto('/verwaltung/bilder');
  await toggle(page).click();
  await expect(toggle(page)).not.toBeChecked();

  // The old one stays until the new one is there.
  await page.goto(address);
  const before = await picture.getAttribute('src');
  await page.getByRole('button', { name: 'Neu malen' }).click();
  await expect(page.getByText('Bild wird neu gemalt')).toBeVisible();
  await expect(picture).toHaveAttribute('src', before!);
  await expect(page.getByRole('button', { name: 'Neu malen' })).toBeVisible({ timeout: 30_000 });
  await expect(picture).not.toHaveAttribute('src', before!);

  const stranger = await otherPhone(browser, page, baseURL!);
  await stranger.context().addCookies(await page.context().cookies());
  await stranger.goto('/');
  await becomeNewPerson(stranger);
  await stranger.goto(address);
  await expect(stranger.getByRole('img', { name: `Gemaltes Bild von ${name}` })).toBeVisible();
  await expect(stranger.getByRole('button', { name: /Neu malen|Bild entfernen/ })).toHaveCount(0);
  await stranger.context().close();

  await page.getByRole('button', { name: 'Bild entfernen' }).click();
  await expect(picture).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Bild malen lassen' })).toBeVisible();
});
