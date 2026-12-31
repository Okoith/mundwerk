import { type Page, expect, test } from '@playwright/test';
import { becomeNewPerson, expectUsable } from './helpers.ts';
import { drawPage } from './page-photo.ts';

/** The drafts of others would be in the way. */
test.beforeEach(({ page }) => becomeNewPerson(page));

const button = (page: Page, name: string | RegExp, exact = true) => page.getByRole('button', { name, exact });
const file = async (name: string, color?: string, title?: string) => ({ name, mimeType: 'image/jpeg', buffer: await drawPage(color, title ? { title } : {}) });

async function pick(page: Page, name: string, files: Awaited<ReturnType<typeof file>>[]) {
  const choosing = page.waitForEvent('filechooser');
  await button(page, name).click();
  await (await choosing).setFiles(files);
}
const cards = (page: Page) => page.getByRole('list', { name: 'Fotos' }).getByRole('listitem');
const review = (page: Page) => expect(page.getByRole('heading', { name: 'Passt das so?' })).toBeVisible({ timeout: 20_000 });

test('from photos to the recipe, with the original kept beside it', async ({ page, browser }) => {
  await page.goto('/neu');
  await page.getByRole('link', { name: 'Rezept fotografieren' }).click();
  await expect(page.getByText('Zum Lesen gehen die Fotos an Claude.')).toBeVisible();
  await expect(button(page, 'Rezept lesen lassen')).toHaveCount(0);
  await expectUsable(page);
  await pick(page, 'Foto hinzufügen', [await file('a.jpg'), await file('b.jpg', '#e8c8a0', 'Seite zwei')]);
  await expect(cards(page)).toHaveCount(2);
  await expectUsable(page);

  // The app is closed before anything is sent.
  const first = await cards(page).nth(0).getByRole('img').evaluate((image: HTMLImageElement) => image.naturalWidth);
  expect(first).toBeGreaterThan(1000);
  await page.goto('/');
  await page.getByRole('link', { name: /Deine Fotos/ }).click();
  await expect(page.getByText('Deine Fotos vom letzten Mal sind noch da.')).toBeVisible();
  await expect(cards(page)).toHaveCount(2);

  await pick(page, 'Noch ein Foto hinzufügen', [await file('c.jpg', '#f8d8d8', 'Seite drei')]);
  await button(page, 'Foto 3 nach oben').click();
  await button(page, 'Foto 2 entfernen').click();
  await pick(page, 'Foto 2 neu machen', [await file('d.jpg', '#e8c8a0', 'Seite zwei')]);
  await expect(cards(page)).toHaveCount(2);

  await button(page, 'Rezept lesen lassen').click();
  await expect(page.getByText('Fotos gespeichert')).toBeVisible();
  await expectUsable(page);
  await review(page);
  const compare = page.getByRole('region', { name: 'Fotos zum Vergleichen' });
  await expect(compare).toContainText('Vergleich die Mengen mit dem Foto.');
  const photo = compare.getByRole('img');
  const width = async () => (await photo.boundingBox())!.width;
  await expect.poll(width).toBeGreaterThan(100);
  const before = await width();
  await button(page, 'Foto größer').click();
  await expect.poll(width).toBeGreaterThan(before * 1.5);
  await button(page, 'Foto kleiner').click();
  await button(page, 'Nächstes Foto').click();
  await expect(compare.getByRole('img', { name: 'Foto 2 von 2' })).toBeVisible();
  await expectUsable(page);
  await expect(page.getByText('„2 cups Buttermilch“')).toBeVisible();
  await expect(page.getByLabel('Menge der Zutat 3')).toHaveValue('');
  // However far down the editor is, the photo stays.
  await button(page, '+ Schritt').scrollIntoViewIfNeeded();
  await expect(photo).toBeInViewport();
  await button(page, 'Zuklappen').click();
  await expect(photo).toHaveCount(0);
  await expectUsable(page);
  await button(page, 'Foto zeigen').click();

  await button(page, 'Speichern').click();
  const question = page.getByRole('alertdialog');
  await expect(question).toContainText('Original am Rezept aufheben?');
  await expectUsable(page);
  await button(page, 'Weiter bearbeiten').click();
  await expect(page).toHaveURL(/entwurf/);
  await button(page, 'Speichern').click();
  await button(page, 'Original aufheben').click();
  await expect(page).toHaveURL(/\/rezepte\//);

  await button(page, 'Original ansehen').click();
  const dialog = page.getByRole('dialog', { name: 'Original' });
  await expect(dialog.getByRole('img', { name: 'Foto 1 von 2' })).toBeVisible();
  await expect.poll(async () => (await dialog.getByRole('img').boundingBox())!.width).toBeGreaterThan(100);
  await expectUsable(page);

  // Everyone can look at it, only the author and admins can delete it.
  const theirs = await browser.newContext({ viewport: page.viewportSize() });
  const other = await theirs.newPage();
  await becomeNewPerson(other);
  await other.goto(new URL(page.url()).pathname);
  await other.getByRole('button', { name: 'Original ansehen' }).click();
  await expect(other.getByRole('dialog').getByRole('img')).toBeVisible();
  await expect(other.getByRole('button', { name: 'Original löschen' })).toHaveCount(0);
  await theirs.close();

  await button(page, 'Original löschen').click();
  await expect(dialog.getByRole('alertdialog')).toContainText('Das Rezept bleibt.');
  await expectUsable(page);
  await button(page, 'Löschen').click();
  await expect(button(page, 'Original ansehen')).toHaveCount(0);
});

test('several recipes on a photo: the app asks which one, and forgets the photo if asked to', async ({ page }) => {
  await page.goto('/neu/fotos');
  await pick(page, 'Foto hinzufügen', [await file('a.jpg', '#3050c0')]);
  await button(page, 'Rezept lesen lassen').click();
  await expect(page.getByRole('heading', { name: 'Welches Rezept meinst du?' })).toBeVisible({ timeout: 20_000 });
  await expectUsable(page);
  await page.goto('/');
  await expect(page.getByRole('link', { name: /wartet auf deine Antwort/ })).toBeVisible();
  await page.getByRole('link', { name: /wartet auf deine Antwort/ }).click();
  await button(page, 'Sternsuppe').click();
  await review(page);
  await expect(page.getByLabel('Gericht', { exact: true })).toHaveValue('Sternsuppe');
  await button(page, 'Speichern').click();
  await button(page, 'Ohne Original speichern').click();
  await expect(page).toHaveURL(/\/rezepte\//);
  await expect(button(page, 'Original ansehen')).toHaveCount(0);
});

test('no recipe on the photo, and no connection while sending', async ({ page, context }) => {
  await page.goto('/neu/fotos');
  await pick(page, 'Foto hinzufügen', [await file('a.jpg', '#30a040')]);
  await context.setOffline(true);
  await button(page, 'Rezept lesen lassen').click();
  await expect(page.getByRole('alert')).toContainText('Deine Fotos bleiben auf dem Handy.');
  await expectUsable(page);
  await context.setOffline(false);
  await button(page, 'Noch einmal abschicken').click();
  await expect(page.getByRole('alert')).toContainText('kein Rezept zu erkennen', { timeout: 20_000 });
  await expectUsable(page);
  await button(page, 'Foto verwerfen').click();
  await expect(page.getByRole('alertdialog')).toContainText('Dieses Foto verwerfen?');
  await button(page, 'Verwerfen').click();
  await expect(page.getByText('Foto verworfen.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Noch nicht fertig' })).toHaveCount(0);
});
