import { type Page, expect, test } from '@playwright/test';
import { admin } from '../playwright.config.ts';
import { expectUsable } from './helpers.ts';

/*
 * A real on-screen keyboard cannot be opened here. "iPhone" plays what visualViewport
 * reports there, "Android" makes the window lower, as "interactive-widget" does.
 */
interface Keyboard {
  open(): Promise<void>;
  close(): Promise<void>;
  /** The part of the screen that stays free. */
  visible: { top: number; bottom: number };
}

const keyboards: Record<string, (page: Page) => Promise<Keyboard>> = {
  async iPhone(page) {
    await page.addInitScript(() => {
      const fake = Object.assign(new EventTarget(), { scale: 1, offsetTop: 0, height: innerHeight });
      Object.defineProperty(window, 'visualViewport', { value: fake });
      Object.assign(window, {
        setVisible(height: number, offsetTop: number) {
          Object.assign(fake, { height, offsetTop });
          fake.dispatchEvent(new Event('resize'));
        },
      });
    });
    const { height } = page.viewportSize()!;
    const visible = { top: 60, bottom: 60 + Math.round(height * 0.5) };
    const set = (size: number, top: number) =>
      page.evaluate(([size, top]) => (window as unknown as { setVisible(size: number, top: number): void }).setVisible(size!, top!), [size, top]);
    return { visible, open: () => set(visible.bottom - visible.top, visible.top), close: () => set(height, 0) };
  },
  async Android(page) {
    const { width, height } = page.viewportSize()!;
    const visible = { top: 0, bottom: Math.round(height * 0.55) };
    return {
      visible,
      open: () => page.setViewportSize({ width, height: visible.bottom }),
      close: () => page.setViewportSize({ width, height }),
    };
  },
};

const save = (page: Page) => page.getByRole('button', { name: 'Speichern' });
const cancel = (page: Page) => page.getByRole('button', { name: 'Abbrechen' });
const title = (page: Page) => page.getByLabel('Gericht', { exact: true });

async function expectVisible(page: Page, { visible }: Keyboard, ...elements: ReturnType<Page['locator']>[]) {
  for (const element of elements) {
    await expect(element).toBeVisible();
    await expect.poll(async () => {
      const box = (await element.boundingBox())!;
      return box.y >= visible.top && box.y + box.height <= visible.bottom;
    }, String(element)).toBe(true);
  }
}

/** Counts how often the buttons come and go, however short. */
const watchBar = (page: Page) =>
  page.evaluate(() => {
    const isThere = () => [...document.querySelectorAll('button')].some((button) => button.textContent === 'Speichern');
    let last = isThere();
    const watched = Object.assign(window, { barChanges: 0 });
    new MutationObserver(() => {
      if (isThere() === last) return;
      last = !last;
      watched.barChanges += 1;
    }).observe(document.body, { childList: true, subtree: true });
  });
const barChanges = (page: Page) => page.evaluate(() => (window as unknown as { barChanges: number }).barChanges);

for (const [name, create] of Object.entries(keyboards)) {
  test(`${name}: the bar makes room for the keyboard and comes back`, async ({ page }) => {
    const keyboard = await create(page);
    await page.goto('/neu/schreiben');
    const step = page.getByLabel('Schritt 1', { exact: true });
    await expect(save(page)).toBeVisible();
    await watchBar(page);
    await step.click();
    await expect(save(page)).toBeVisible();
    await keyboard.open();
    await expect(save(page)).toHaveCount(0);
    await expect(cancel(page)).toHaveCount(0);
    await expectVisible(page, keyboard, step);
    expect(await barChanges(page)).toBe(1);

    // To other fields, with nothing focused in between as on a real phone.
    for (const field of [page.getByLabel('Zutat 1', { exact: true }), title(page), page.getByLabel('Beschreibung')]) {
      await page.evaluate(() => (document.activeElement as HTMLElement).blur());
      await page.waitForTimeout(80);
      await field.focus();
      await page.waitForTimeout(80);
    }
    await page.waitForTimeout(400);
    expect(await barChanges(page)).toBe(1);

    await keyboard.close();
    await expect(save(page)).toBeVisible();
    expect(await barChanges(page)).toBe(2);
    await expectUsable(page);
  });

  test(`${name}: messages stay visible above the keyboard`, async ({ page }) => {
    const keyboard = await create(page);
    await page.goto('/neu/schreiben');
    await page.getByLabel('Schritt 1', { exact: true }).fill('Kochen.');
    await save(page).click();
    // The phone opens the keyboard, because the wrong field gets the focus.
    await expect(title(page)).toBeFocused();
    await keyboard.open();
    await expectVisible(page, keyboard, page.getByText('Trag noch ein, wie das Gericht heißt.'), title(page));
    await expect(save(page)).toHaveCount(0);

    await title(page).fill('Mondsuppe');
    await expect(page.getByRole('alert').filter({ hasText: /./ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Schritt 1 entfernen' }).click();
    await title(page).focus();
    const undo = page.getByRole('button', { name: 'Zurückholen' });
    await expectVisible(page, keyboard, undo);
    await undo.click();
    await expect(page.getByLabel('Schritt 1', { exact: true })).toHaveValue('Kochen.');

    await keyboard.close();
    await cancel(page).click();
    await title(page).focus();
    await keyboard.open();
    await expectVisible(page, keyboard, page.getByText('Dein neues Rezept verwerfen?'), page.getByRole('button', { name: 'Verwerfen' }));
  });

  test(`${name}: the first tap on save counts`, async ({ page }) => {
    const keyboard = await create(page);
    await page.goto('/neu/schreiben');
    await title(page).fill(`Mondsuppe ${Math.random()}`);
    await keyboard.open();
    await expect(save(page)).toHaveCount(0);
    // Closed with the back button, so the field still has the focus.
    await keyboard.close();
    await expect(title(page)).toBeFocused();
    const box = (await save(page).boundingBox())!;
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Mondsuppe');
  });
}

test('on a computer the bar always stays', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1200, height: 900 }, storageState: admin.state, isMobile: false, hasTouch: false });
  const page = await context.newPage();
  await page.goto('/neu/schreiben');
  await title(page).click();
  await page.setViewportSize({ width: 1200, height: 450 });
  await page.waitForTimeout(400);
  await expect(save(page)).toBeVisible();
  await context.close();
});

test('a long name can be seen and edited to its end', async ({ page }) => {
  await page.goto('/neu/schreiben');
  const before = (await title(page).boundingBox())!.height;
  const name = `${'Sehr lange Suppe mit allem '.repeat(4)}zu Ende`.slice(0, 120);
  await title(page).fill(name);
  const { fits, height } = await title(page).evaluate((field) => ({ fits: field.scrollHeight <= field.clientHeight + 1, height: field.clientHeight }));
  expect(fits).toBe(true);
  expect(height).toBeGreaterThan(before);
  await expectUsable(page);

  await title(page).fill('Mond');
  await title(page).press('End');
  await title(page).press('Enter');
  await title(page).pressSequentially('suppe');
  await expect(title(page)).toHaveValue('Mondsuppe');
  await title(page).fill('Mond\nsuppe\r\nfein');
  await expect(title(page)).toHaveValue('Mond suppe fein');
});
