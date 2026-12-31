import { expect, test } from '@playwright/test';

const pages = [
  { link: 'Suche', path: '/suche', heading: 'Suche' },
  { link: 'Einkauf', path: '/einkauf', heading: 'Einkaufsliste' },
  { link: 'Gemerkt', path: '/gemerkt', heading: 'Gemerkt' },
  { link: 'Start', path: '/', heading: 'Was kochen wir heute?' },
];

test('menu opens every page, without blocked or external requests', async ({ page, baseURL }) => {
  const problems: string[] = [];
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('request', (request) => {
    if (!request.url().startsWith(baseURL!)) problems.push(`external request: ${request.url()}`);
  });

  await page.goto('/');
  const menu = page.getByRole('navigation', { name: 'Hauptmenü' });
  for (const { link, path, heading } of pages) {
    await menu.getByRole('link', { name: link }).click();
    await expect(page).toHaveURL(path);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
    await expect(menu.getByRole('link', { name: link })).toHaveAttribute('aria-current', 'page');

    const overflow = await page.evaluate(() => {
      const main = document.querySelector('main')!;
      return Math.max(main.scrollWidth - main.clientWidth, document.body.scrollWidth - innerWidth);
    });
    expect(overflow, `${path} scrolls sideways`).toBeLessThanOrEqual(0);
  }
  // The editor has its own bar instead of the menu.
  await menu.getByRole('link', { name: 'Neu' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Erzähl mir dein Rezept');
  await expect(menu).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('links are large enough for a finger, and the menu stays visible', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('navigation')).toBeVisible();
  for (const link of await page.getByRole('link').all()) {
    const box = (await link.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
  }
  await expect(page.getByRole('navigation')).toBeInViewport({ ratio: 1 });
});

test('start page heading does not run into the picture', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const gap = await page.evaluate(() => {
    // The heading box is wider than its text, so the text itself is measured.
    const text = document.createRange();
    text.selectNodeContents(document.querySelector('h1')!);
    return document.querySelector('header img')!.getBoundingClientRect().left - text.getBoundingClientRect().right;
  });
  expect(gap).toBeGreaterThanOrEqual(8);
});

test('fonts from the design are really loaded', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const loaded = await page.evaluate(() =>
    [...document.fonts].filter((font) => font.status === 'loaded').map((font) => font.family.replace(/['"]/g, '')),
  );
  expect(loaded).toEqual(expect.arrayContaining(['Nunito', 'Young Serif']));
});

test('manifest makes the app installable and all icons exist', async ({ page, request }) => {
  await page.goto('/');
  const href = await page.locator('link[rel=manifest]').getAttribute('href');
  const manifest = await (await request.get(href!)).json();
  expect(manifest).toMatchObject({ name: 'Mundwerk', display: 'standalone', theme_color: '#4F5A2E' });
  expect(manifest.icons.some((icon: { purpose?: string }) => icon.purpose === 'maskable')).toBe(true);
  for (const src of [...manifest.icons.map((icon: { src: string }) => icon.src), '/apple-touch-icon.png']) {
    const response = await request.get(src);
    expect(response.headers()['content-type'], src).toBe('image/png');
  }
});
