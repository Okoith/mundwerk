import { type Page, expect, test } from '@playwright/test';
import { becomeNewPerson, expectUsable } from './helpers.ts';

const title = (page: Page) => page.getByRole('heading', { level: 1 });
const tidyButton = (page: Page) => page.getByRole('button', { name: 'Aufräumen', exact: true });
const step = (page: Page) => page.getByLabel('Schritt 1', { exact: true });
const accept = (page: Page) => page.getByRole('button', { name: 'Übernehmen' });

async function write(page: Page, text: string) {
  await page.goto('/neu/schreiben');
  await expect(tidyButton(page)).toHaveCount(0);
  await page.getByLabel('Gericht', { exact: true }).fill('Mondsuppe');
  await page.getByLabel('Menge der Zutat 1').fill('500');
  await page.getByLabel('Zutat 1', { exact: true }).fill('mondkartoffeln');
  await step(page).fill(text);
}

test.describe('as an own person', () => {
  test.beforeEach(({ page }) => becomeNewPerson(page));

  test('a proposal shows what changes, and can be taken back', async ({ page }) => {
    await write(page, 'alles lange kochen');
    await tidyButton(page).click();
    await expect(page.getByText('Claude räumt auf …')).toBeVisible();
    await expectUsable(page);
    // Closing the app does no harm.
    await page.reload();
    await page.getByRole('button', { name: 'Ansehen' }).click();
    await expect(page.getByRole('heading', { name: 'Das würde sich ändern' })).toBeInViewport();
    await expect(page.getByText('Alles lange kochen.')).toBeVisible();
    await expect(page.getByText('Neu: 500 g Mondkartoffeln')).toBeVisible();
    await expectUsable(page);
    await expect(step(page)).toHaveValue('alles lange kochen');

    await accept(page).click();
    await expect(step(page)).toHaveValue('Alles lange kochen.');
    await expect(page.getByText('Dafür: Mondkartoffeln')).toBeVisible();
    await page.getByRole('button', { name: 'Zurückholen' }).click();
    await expect(step(page)).toHaveValue('alles lange kochen');

    await tidyButton(page).click();
    await accept(page).click();
    await page.getByRole('button', { name: 'Speichern' }).click();
    await expect(title(page)).toHaveText('Mondsuppe');
    await expect(page.getByText('Alles lange kochen.')).toBeVisible();
    // The amount stays away, nobody said how much of it belongs here.
    await expect(page.getByRole('list', { name: 'Zutaten und Zeiten zu Schritt 1' })).toHaveText('Mondkartoffeln');

    // Another text is another step.
    await page.getByRole('link', { name: 'Bearbeiten' }).click();
    await expect(page.getByText('Dafür: Mondkartoffeln')).toBeVisible();
    await step(page).fill('Erst einmal warten.');
    await expect(page.getByText('Dafür: Mondkartoffeln')).toHaveCount(0);
  });

  test('whoever goes on typing gets no outdated proposal', async ({ page }) => {
    await write(page, 'alles lange kochen');
    await tidyButton(page).click();
    await expect(page.getByText('Claude räumt auf …')).toBeVisible();
    await step(page).fill('alles kurz kochen');
    await expect(page.getByText('Der Vorschlag passt nicht mehr')).toBeVisible();
    await expect(accept(page)).toHaveCount(0);
    await expectUsable(page);
    await page.getByRole('button', { name: 'Noch einmal aufräumen' }).click();
    await accept(page).click();
    await expect(step(page)).toHaveValue('Alles kurz kochen.');
  });

  test('a failure says what is wrong and changes nothing', async ({ page }) => {
    await write(page, 'der Herd ist überlastet');
    await tidyButton(page).click();
    await expect(page.getByRole('alert').filter({ hasText: 'nicht angenommen' })).toBeVisible();
    await expectUsable(page);
    await page.getByRole('button', { name: 'Lass gut sein' }).click();
    await expect(tidyButton(page)).toBeVisible();
    await expect(step(page)).toHaveValue('der Herd ist überlastet');
  });

  test('without Claude on the server there is no button', async ({ page }) => {
    const session = await page.evaluate(async () => (await (await fetch('/api/session')).json()) as object);
    await page.route('**/api/session', (route) => route.fulfill({ json: { ...session, canTidy: false } }));
    await write(page, 'alles lange kochen');
    await expect(page.getByRole('button', { name: 'Speichern' })).toBeVisible();
    await expect(tidyButton(page)).toHaveCount(0);
  });
});

test('the administration shows the costs and changes the limits', async ({ page }) => {
  await page.goto('/verwaltung');
  await page.getByRole('link', { name: /KI-Verbrauch/ }).click();
  await expect(title(page)).toHaveText('KI-Verbrauch');
  await expect(page.getByText(/von \d+,\d\d \$/)).toBeVisible();
  await expectUsable(page);
  // The value stays, other tests depend on it.
  await page.getByLabel('Dollar im Monat').fill('viel');
  await page.getByRole('button', { name: 'Obergrenzen speichern' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'eine Zahl' })).toBeVisible();
  await page.getByLabel('Dollar im Monat').fill('50,5');
  await page.getByLabel('Aufrufe je Person').fill('20');
  await page.getByRole('button', { name: 'Obergrenzen speichern' }).click();
  await expect(page.getByText('Obergrenzen gespeichert.')).toBeVisible();
  await expect(page.getByText('von 50,50 $')).toBeVisible();
});
