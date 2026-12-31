import { type Page, expect, test } from '@playwright/test';
import sharp from 'sharp';
import { expectUsable } from './helpers.ts';

const colour = (background: string) => sharp({ create: { width: 1200, height: 900, channels: 3, background } }).jpeg().toBuffer();
const [tomato, leek] = [await colour('#c03020'), await colour('#3a7a30')];
const file = (buffer: Buffer, name = 'foto.jpg') => ({ name, mimeType: 'image/jpeg', buffer });
const newTitle = () => `Fototopf ${Math.random().toString(36).slice(2, 8)}`;
const title = (page: Page) => page.getByLabel('Gericht', { exact: true });
const save = (page: Page) => page.getByRole('button', { name: 'Speichern' }).click();
const alert = (page: Page) => page.getByRole('alert').filter({ hasText: /./ });

async function pick(page: Page, button: string, photo = file(tomato)) {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: button, exact: true }).click();
  await (await chooser).setFiles(photo);
}

const loaded = (page: Page, name: string) =>
  expect.poll(() => page.getByRole('img', { name, exact: true }).evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);

const storedPhotos = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const opening = indexedDB.open('mundwerk', 1);
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const counting = opening.result.transaction('fotos').objectStore('fotos').count();
          counting.onsuccess = () => {
            opening.result.close();
            resolve(counting.result);
          };
        };
      }),
  );

/** Holds back every upload until it is told what to do. */
async function holdUploads(page: Page) {
  let decide: (answer: 'go' | 'fail') => void = () => {};
  const answer = new Promise<'go' | 'fail'>((resolve) => (decide = resolve));
  await page.route('**/api/images', async (route) => ((await answer) === 'go' ? route.continue() : route.abort()).catch(() => {}));
  return decide;
}

test('add photos, save while they are on their way, replace and remove them', async ({ page }) => {
  const problems: string[] = [];
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  await page.goto('/neu/schreiben');
  const name = newTitle();
  await title(page).fill(name);
  await page.getByLabel('Schritt 1', { exact: true }).fill('Tomaten schneiden.');
  const decide = await holdUploads(page);
  await pick(page, 'Titelbild auswählen');
  await loaded(page, 'Titelbild');
  await expect(page.getByRole('progressbar', { name: 'Titelbild hochladen' })).toBeVisible();
  await pick(page, 'Foto zu Schritt 1 hinzufügen', file(leek));
  await expectUsable(page);
  await save(page);
  await expect(page.getByRole('button', { name: 'Wartet auf Fotos …' })).toBeDisabled();
  await title(page).fill(`${name} neu`);
  decide('go');

  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${name} neu`);
  await loaded(page, `Foto von ${name} neu`);
  const stepPhoto = page.getByRole('img', { name: 'Foto zu Schritt 1' });
  await stepPhoto.scrollIntoViewIfNeeded();
  await loaded(page, 'Foto zu Schritt 1');
  const text = (await page.getByText('Tomaten schneiden.').boundingBox())!;
  expect((await stepPhoto.boundingBox())!.y).toBeLessThan(text.y);
  await expectUsable(page);

  await page.goto('/');
  const card = page.getByRole('listitem').filter({ hasText: `${name} neu` });
  await expect(card.locator('img')).toHaveAttribute('src', /\/media\/.+-klein\.webp$/);
  await card.getByRole('link').click();

  await page.getByRole('link', { name: 'Rezept bearbeiten' }).click();
  const before = await page.getByRole('img', { name: 'Titelbild' }).getAttribute('src');
  await pick(page, 'Titelbild ersetzen', file(leek));
  await expect(page.getByRole('button', { name: 'Titelbild ersetzen' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Titelbild' })).not.toHaveAttribute('src', before!);
  await expect(page.getByRole('img', { name: 'Titelbild' })).toHaveAttribute('src', /^\/media\//);
  await page.getByRole('button', { name: 'Foto zu Schritt 1 entfernen' }).click();
  await expect(page.getByText('Foto zu Schritt 1 entfernt.')).toBeVisible();
  await page.getByRole('button', { name: 'Zurückholen' }).click();
  await expect(page.getByRole('img', { name: 'Foto zu Schritt 1' })).toBeVisible();
  await page.getByRole('button', { name: 'Foto zu Schritt 1 entfernen' }).click();
  await expectUsable(page);
  await save(page);
  await expect(page.getByText('Änderungen gespeichert.')).toBeVisible();
  await loaded(page, `Foto von ${name} neu`);
  await expect(page.getByRole('img', { name: 'Foto zu Schritt 1' })).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('a photo without a network survives closing the app and is uploaded later', async ({ page }) => {
  await page.goto('/neu/schreiben');
  const name = newTitle();
  await title(page).fill(name);
  await page.route('**/api/images', (route) => route.abort());
  await pick(page, 'Titelbild auswählen');
  await expect(alert(page)).toContainText('Keine Verbindung');
  await expectUsable(page);
  await save(page);
  await expect(page.getByText('Ein Foto ist noch nicht hochgeladen.')).toBeVisible();

  await page.reload();
  await expect(title(page)).toHaveValue(name);
  await loaded(page, 'Titelbild');
  await expect(alert(page)).toContainText('Keine Verbindung');
  await page.unroute('**/api/images');
  await page.getByRole('button', { name: 'Titelbild noch einmal hochladen' }).click();
  await expect(page.getByRole('button', { name: 'Titelbild ersetzen' })).toBeVisible();

  await page.reload();
  await loaded(page, 'Titelbild');
  await save(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
  await loaded(page, `Foto von ${name}`);
});

test('a photo counts at once, even if the phone is slow to store it', async ({ page }) => {
  await page.addInitScript(() => {
    IDBFactory.prototype.open = () => ({}) as IDBOpenDBRequest;
  });
  await page.goto('/neu/schreiben');
  const name = newTitle();
  await title(page).fill(name);
  await pick(page, 'Titelbild auswählen');
  await save(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
  await loaded(page, `Foto von ${name}`);
});

test('an upload that was interrupted goes on by itself after opening the app again', async ({ page }) => {
  await page.goto('/neu/schreiben');
  await title(page).fill(newTitle());
  await holdUploads(page);
  await pick(page, 'Titelbild auswählen');
  await expect(page.getByRole('progressbar')).toBeVisible();
  await expect.poll(() => storedPhotos(page)).toBe(1);
  await page.unroute('**/api/images');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Titelbild ersetzen' })).toBeVisible();
});

test('cancel an upload', async ({ page }) => {
  await page.goto('/neu/schreiben');
  const name = newTitle();
  await title(page).fill(name);
  await holdUploads(page);
  await pick(page, 'Titelbild auswählen');
  await save(page);
  await page.getByRole('button', { name: 'Titelbild: Hochladen abbrechen' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
  await expect(page.getByRole('img', { name: `Foto von ${name}` })).toHaveCount(0);
});

test('a file that is no photo is explained', async ({ page }) => {
  await page.goto('/neu/schreiben');
  await title(page).fill(newTitle());
  await pick(page, 'Titelbild auswählen', file(Buffer.from('kein Bild'.repeat(20))));
  await expect(alert(page)).toHaveText('Diese Datei ist kein Foto. Es gehen JPG, PNG und WebP.');
  await page.getByRole('button', { name: 'Titelbild entfernen' }).click();
  await expect(alert(page)).toHaveCount(0);
});

test('photos over 15 MB are made smaller on the phone', async ({ page }) => {
  await page.goto('/neu/schreiben');
  await title(page).fill(newTitle());
  await pick(page, 'Titelbild auswählen', file(Buffer.concat([tomato, Buffer.alloc(16 * 1024 * 1024)])));
  await expect(page.getByRole('button', { name: 'Titelbild ersetzen' })).toBeVisible();
  await loaded(page, 'Titelbild');
});

test.describe('on Android', () => {
  test.use({ userAgent: 'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36' });
  test('the camera has a button of its own', async ({ page }) => {
    await page.goto('/neu/schreiben');
    await expect(page.getByRole('button', { name: 'Titelbild auswählen, mit der Kamera' })).toBeVisible();
    await expect(page.locator('[data-field=cover] input[capture=environment]')).toHaveCount(1);
    await pick(page, 'Titelbild auswählen, mit der Kamera');
    await expect(page.getByRole('button', { name: 'Titelbild ersetzen', exact: true })).toBeVisible();
    await expectUsable(page);
  });
});
