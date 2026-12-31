import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { type Page, expect, test } from '@playwright/test';
import { expectUsable } from './helpers.ts';

async function open(page: Page, baseURL: string) {
  const id = randomUUID();
  const recipe = { title: 'Mondsuppe: "Omas beste"', description: '', minutes: null, basePortions: 4, tags: [], coverImageId: null, ingredients: [{ amount: 500, unit: 'g', name: 'Mondkartoffeln' }], steps: [{ text: 'Rühren.', imageId: null }] };
  const response = await page.request.put(`/api/recipes/${id}`, { headers: { Origin: baseURL }, data: { baseVersion: null, recipe } });
  expect(response.status()).toBe(200);
  await page.goto(`/rezepte/${id}`);
}

const make = (page: Page) => page.getByRole('button', { name: 'Als PDF teilen' });

test('makes the PDF for the chosen portions and saves it where nothing can be shared', async ({ page, baseURL }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'canShare', { value: undefined }));
  await open(page, baseURL!);
  await page.getByRole('button', { name: 'Eine Portion mehr' }).click({ force: true });
  const asked = page.waitForRequest('**/pdf?portions=5');
  await make(page).click();
  await asked;
  await expect(page.getByText('Das PDF ist fertig.')).toBeVisible();
  await expectUsable(page);
  const saving = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Herunterladen' }).click();
  const file = await saving;
  expect(file.suggestedFilename()).toBe('Mondsuppe Omas beste.pdf');
  expect(fs.readFileSync(await file.path()).subarray(0, 5).toString()).toBe('%PDF-');
  // It would have the wrong amounts now.
  await page.getByRole('button', { name: 'Eine Portion mehr' }).click({ force: true });
  await expect(make(page)).toBeVisible();
});

test('a phone gets its own menu, and only after a fresh tap', async ({ page, baseURL }) => {
  await page.addInitScript(() => {
    const shared: string[] = [];
    let result = 'AbortError';
    Object.assign(window, { shared });
    Object.defineProperty(navigator, 'canShare', { value: ({ files }: ShareData) => files?.[0]?.type === 'application/pdf' });
    Object.defineProperty(navigator, 'share', {
      value: async ({ files }: ShareData) => {
        shared.push(`${files![0]!.name} ${navigator.userActivation.isActive}`);
        const name = result;
        result = 'NotAllowedError';
        throw new DOMException('', name);
      },
    });
  });
  await open(page, baseURL!);
  await make(page).click();
  const share = page.getByRole('button', { name: 'Teilen', exact: true });
  await expect(share).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { shared: string[] }).shared)).toEqual([]);
  await expectUsable(page);
  // The menu was closed again.
  await share.click();
  await expect(share).toBeEnabled();
  await expect(page.getByRole('alert')).toHaveCount(0);
  // The phone does not want to.
  await share.click();
  await expect(page.getByRole('link', { name: 'Herunterladen' })).toBeVisible();
  await expect(page.getByText(/Teilen geht auf diesem Gerät gerade nicht/)).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { shared: string[] }).shared)).toEqual(Array(2).fill('Mondsuppe Omas beste.pdf true'));
});

test('says what to do if it does not work', async ({ page, baseURL }) => {
  await open(page, baseURL!);
  await page.route('**/pdf?*', (route) => route.abort());
  await make(page).click();
  await expect(page.getByText(/Keine Verbindung zu Mundwerk/)).toBeVisible();
  await page.unroute('**/pdf?*');
  await make(page).click();
  await expect(page.getByText('Das PDF ist fertig.')).toBeVisible();
});
