import { type Page, expect, test } from '@playwright/test';
import sharp from 'sharp';
import { becomeNewPerson, expectUsable } from './helpers.ts';

/** What someone is cooking belongs to the account and the phone. */
test.beforeEach(({ page }) => becomeNewPerson(page));

const LONG = 'Den Teig mit beiden Händen kräftig durchkneten, bis er glatt ist und nicht mehr klebt. '.repeat(22).trim();
const STEPS = [
  { text: 'Kartoffeln schälen und 20 Minuten kochen.' },
  { text: 'Die Zwiebeln 5 Minuten anbraten.' },
  { text: 'Alles gut verrühren.' },
  { text: LONG },
  { text: 'Im Ofen 10 bis 15 Minuten backen.' },
];

async function addRecipe(page: Page, { title = 'Mondauflauf', steps = STEPS as { text: string; imageId?: string }[] } = {}) {
  return page.evaluate(
    async (recipe) => {
      const id = crypto.randomUUID();
      const reply = await fetch(`/api/recipes/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseVersion: null, recipe }),
      });
      if (!reply.ok) throw new Error(await reply.text());
      return id;
    },
    {
      title: `${title} ${Math.random().toString(36).slice(2, 8)}`,
      description: '',
      minutes: null,
      basePortions: 4,
      tags: [],
      coverImageId: null,
      ingredients: [
        { amount: 800, unit: 'g', name: 'Kartoffeln' },
        { amount: 2, unit: 'Stück', name: 'Zwiebeln' },
        { amount: null, unit: 'g', name: 'Salz' },
      ],
      steps: steps.map((step) => ({ imageId: null, ingredients: [], ...step })),
    },
  );
}

async function addPhoto(page: Page, color: string): Promise<string> {
  const photo = await sharp({ create: { width: 900, height: 700, channels: 3, background: color } }).jpeg().toBuffer();
  return page.evaluate(async (bytes) => {
    const reply = await fetch('/api/images', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: new Uint8Array(bytes) });
    return ((await reply.json()) as { id: string }).id;
  }, [...photo]);
}

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name });
const place = (page: Page) => page.getByText(/^Schritt \d+ von \d+$/);
const understood = (page: Page) => button(page, 'Verstanden').click();
const alarm = (page: Page) => page.getByRole('alertdialog', { name: 'Zeit ist um' });
const go = async (page: Page, id: string) => {
  await page.goto(`/rezepte/${id}/kochen`);
  await expect(place(page)).toBeVisible();
};

test('from the recipe through all steps, always sideways', async ({ page }) => {
  const id = await addRecipe(page);
  await page.goto(`/rezepte/${id}`);
  await button(page, 'Eine Portion mehr').click();
  await page.getByRole('link', { name: 'Kochmodus starten' }).click();
  await expect(place(page)).toHaveText('Schritt 1 von 5');
  await expect(page.getByRole('complementary', { name: 'Zutaten für Schritt 1' })).toContainText('1 kg Kartoffeln');
  await expectUsable(page);
  // Wider than high as one sees it, so turned if the phone is held upright.
  const { width, height } = page.viewportSize()!;
  const turned = await page.locator('.cook-turn').evaluate((element) => [(element as HTMLElement).offsetWidth, (element as HTMLElement).offsetHeight]);
  expect(turned).toEqual([Math.max(width, height), Math.min(width, height)]);
  for (const name of ['Weiter', 'Timer 20 Min.']) {
    const { width, height } = (await button(page, name).boundingBox())!;
    expect(Math.min(width, height)).toBeGreaterThanOrEqual(56);
  }

  await button(page, 'Alle Zutaten').click();
  await expect(page.getByRole('dialog')).toContainText('Für 5 Portionen');
  await expect(page.getByRole('dialog')).toContainText('Salz');
  await expectUsable(page);
  await button(page, 'Schließen').click();
  await expect(place(page)).toHaveText('Schritt 1 von 5');

  await button(page, 'Weiter').click();
  await button(page, 'Weiter').click();
  // Neither photo nor ingredients, so the text gets everything.
  await expect(page.getByRole('complementary')).toHaveCount(0);
  await expectUsable(page);

  await button(page, 'Weiter').click();
  const text = page.getByText(LONG);
  expect(await text.evaluate((element) => parseFloat(getComputedStyle(element).fontSize))).toBe(20);
  const box = page.locator('[data-step-text]');
  expect(await box.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  await expect(button(page, 'Weiter')).toBeInViewport({ ratio: 1 });
  await expect(button(page, 'Zurück')).toBeInViewport({ ratio: 1 });
  await expectUsable(page);

  await button(page, 'Weiter').click();
  expect(await page.getByText(STEPS[4]!.text).evaluate((element) => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThan(20);
  await button(page, 'Fertig').click();
  await expect(page).toHaveURL(`/rezepte/${id}`);
  await expect(page.getByRole('link', { name: 'Kochmodus starten' })).toBeVisible();
});

test('swiping turns the page, whichever way the phone is held', async ({ page }) => {
  await go(page, await addRecipe(page));
  const { width, height } = page.viewportSize()!;
  const swipe = (along: number, across = 0) =>
    page.locator('.cook-turn > div').first().evaluate(
      (element, [dx, dy]) => {
        const touch = (x: number, y: number) => new Touch({ identifier: 1, target: element, clientX: x, clientY: y });
        const send = (type: string, at: Touch, touches: Touch[]) => element.dispatchEvent(new TouchEvent(type, { bubbles: true, touches, changedTouches: [at] }));
        const start = touch(150, 150);
        send('touchstart', start, [start]);
        send('touchend', touch(150 + dx!, 150 + dy!), []);
      },
      // Turned clockwise, to the right is down.
      height > width ? [across, along] : [along, across],
    );
  await swipe(-90);
  await expect(place(page)).toHaveText('Schritt 2 von 5');
  await swipe(90);
  await expect(place(page)).toHaveText('Schritt 1 von 5');
  await swipe(90);
  await swipe(-60, 90);
  await swipe(-20);
  await expect(place(page)).toHaveText('Schritt 1 von 5');
});

test('several timers across steps, with pause, one minute more, and the rest of a range', async ({ page }) => {
  await page.clock.install();
  await go(page, await addRecipe(page));
  await button(page, 'Timer 20 Min.').click();
  await expect(page.getByRole('alertdialog')).toContainText('kann der Timer nicht zuverlässig klingeln');
  await expectUsable(page);
  await understood(page);
  await button(page, 'Weiter').click();
  await button(page, 'Timer 5 Min.').click();
  // Said only once.
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  const other = page.getByRole('list', { name: 'Timer in anderen Schritten' });
  await expect(other).toHaveText(/Schritt 1: noch (20:00|19:5\d)/);
  await expectUsable(page);

  await button(page, /^Timer 5 Minuten/).click();
  await button(page, 'Pause').click();
  await button(page, '+ 1 Minute').click();
  await expectUsable(page);
  const left = await page.getByRole('timer').textContent();
  expect(left).toMatch(/^(6:00|5:5\d)$/);
  await page.clock.runFor(60_000);
  await expect(page.getByRole('timer')).toHaveText(left!);
  await button(page, 'Weiterlaufen lassen').click();
  await button(page, 'Schließen').click();

  await page.clock.runFor(6 * 60_000);
  await expect(alarm(page)).toContainText('Schritt 2: 5 Minuten');
  await expect(alarm(page)).not.toContainText('Schritt 1');
  await expectUsable(page);
  await alarm(page).getByRole('button', { name: 'Ausschalten' }).click();
  await expect(alarm(page)).toHaveCount(0);

  for (let step = 3; step <= 5; step += 1) await button(page, 'Weiter').click();
  await button(page, 'Timer 10 Min.').click();
  await other.getByRole('button').click();
  await expect(place(page)).toHaveText('Schritt 1 von 5');
  await page.clock.runFor(10 * 60_000 + 1000);
  await expect(alarm(page)).toContainText('Schritt 5: 10 bis 15 Minuten');
  await alarm(page).getByRole('button', { name: 'Noch 5 Minuten' }).click();
  await expect(other).toHaveText(/Schritt 5: noch (5:00|4:5\d)/);

  // Both at once.
  await page.clock.runFor(6 * 60_000);
  await expect(alarm(page).getByRole('listitem')).toHaveCount(2);
  await expectUsable(page);
  await alarm(page).getByRole('button', { name: 'Ausschalten' }).first().click();
  await alarm(page).getByRole('button', { name: '+ 1 Minute' }).click();
  await expect(alarm(page)).toHaveCount(0);

  await button(page, 'Kochmodus beenden').click();
  await expect(page.getByRole('alertdialog')).toContainText('Ein Timer läuft noch.');
  await expectUsable(page);
  await button(page, 'Weiterkochen').click();
  await expect(place(page)).toBeVisible();
  await button(page, 'Kochmodus beenden').click();
  await button(page, 'Timer beenden und aufhören').click();
  await expect(page.getByRole('link', { name: 'Kochmodus starten' })).toBeVisible();
});

test('closing the app loses neither the step nor the timer, and says what is over since when', async ({ page, context }) => {
  const start = new Date('2026-05-01T12:00:00Z').getTime();
  await page.clock.install({ time: start });
  const id = await addRecipe(page);
  await go(page, id);
  await button(page, 'Weiter').click();
  await button(page, 'Timer 5 Min.').click();
  await understood(page);
  await page.reload();
  await expect(place(page)).toHaveText('Schritt 2 von 5');
  await expect(button(page, /^Timer 5 Minuten, noch [45]:/)).toBeVisible();
  await page.close();

  const reopened = await context.newPage();
  await reopened.clock.install({ time: start + 9 * 60_000 });
  await reopened.goto('/');
  // Wherever the app opens.
  await expect(reopened.getByText('Schritt 2: Zeit ist um!')).toBeVisible();
  await expectUsable(reopened);
  await reopened.getByRole('link', { name: /Schritt 2: Zeit ist um/ }).click();
  await expect(alarm(reopened)).toContainText(/Abgelaufen vor (3|4) Minuten/);
  await alarm(reopened).getByRole('button', { name: 'Ausschalten' }).click();
  await expect(place(reopened)).toHaveText('Schritt 2 von 5');
  await reopened.close();

  const nextDay = await context.newPage();
  await nextDay.clock.install({ time: start + 13 * 60 * 60_000 });
  await nextDay.goto(`/rezepte/${id}`);
  await expect(nextDay.getByRole('link', { name: 'Kochmodus starten' })).toBeVisible();
});

test('without a network everything goes on, also after a restart', async ({ page, context }) => {
  const [red, blue] = [await addPhoto(page, '#c03020'), await addPhoto(page, '#2040a0')];
  const id = await addRecipe(page, { steps: [{ text: 'Eins.', imageId: red }, { text: 'Die Zwiebeln 5 Minuten anbraten.', imageId: blue }] });
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  await page.goto(`/rezepte/${id}`);
  const loaded = page.waitForResponse(`**/media/${blue}.webp`);
  await page.getByRole('link', { name: 'Kochmodus starten' }).click();
  await (await loaded).finished();
  await expect(page.getByRole('img', { name: 'Foto zu Schritt 1' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => new Promise((resolve) => {
    const open = indexedDB.open('mundwerk-kochen');
    open.onsuccess = () => {
      const count = open.result.transaction('fotos').objectStore('fotos').count();
      count.onsuccess = () => (open.result.close(), resolve(count.result));
    };
  }))).toBe(2);

  await context.setOffline(true);
  await button(page, 'Weiter').click();
  const photo = page.getByRole('img', { name: 'Foto zu Schritt 2' });
  const isShown = () => photo.evaluate((image) => (image as HTMLImageElement).naturalWidth > 0);
  await expect.poll(isShown).toBe(true);
  await expect(page.getByRole('list', { name: 'Zutaten für Schritt 2' })).toHaveText('2 Zwiebeln');
  await expectUsable(page);
  await page.goto('/');
  await page.getByRole('link', { name: /weiterkochen$/ }).click();
  await expect(place(page)).toHaveText('Schritt 2 von 2');
  await expect.poll(isShown).toBe(true);
  await button(page, 'Timer 5 Min.').click();
  await understood(page);
  await expect(button(page, /^Timer 5 Minuten, noch/)).toBeVisible();
  await context.setOffline(false);
});

test('one recipe at a time, and nothing is left after logging out', async ({ page }) => {
  const [first, second] = [await addRecipe(page), await addRecipe(page, { title: 'Sternsuppe' })];
  await go(page, first);
  await button(page, 'Timer 20 Min.').click();
  await understood(page);
  await page.goto('/einkauf');
  await expect(page.getByRole('link', { name: /Weiterkochen/ })).toContainText('noch 19:');
  await page.goto(`/rezepte/${second}/kochen`);
  await expect(page.getByRole('heading', { name: 'Da kocht noch etwas' })).toBeVisible();
  await expectUsable(page);
  await button(page, 'Timer beenden und das neue kochen').click();
  await expect(place(page)).toBeVisible();
  await expect(page.getByText(/Sternsuppe/).first()).toBeVisible();
  await page.goto('/konto');
  await button(page, 'Abmelden').click();
  await expect(page.getByLabel('Dein Name')).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('mundwerk:kochen:')))).toEqual([]);
});

test('says so when the screen cannot be kept on', async ({ page }) => {
  const id = await addRecipe(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'wakeLock', { value: { request: () => Promise.reject(new DOMException('', 'NotAllowedError')) } });
  });
  await go(page, id);
  await expect(page.getByText('Dein Bildschirm kann gleich ausgehen.')).toBeVisible();
  await expectUsable(page);
  await button(page, 'Ok').click();
  await expect(page.getByText('Dein Bildschirm kann gleich ausgehen.')).toHaveCount(0);
});

test('rings for a minute at most, and stops when someone switches it off', async ({ page }) => {
  await page.clock.install();
  // Whether it can be heard is up to a real phone, here only the strikes are counted.
  await page.addInitScript(() => {
    const { start } = OscillatorNode.prototype;
    Object.assign(window, { strikes: 0 });
    OscillatorNode.prototype.start = function (when) {
      (window as unknown as { strikes: number }).strikes += 1;
      return start.call(this, when);
    };
  });
  const strikes = () => page.evaluate(() => (window as unknown as { strikes: number }).strikes);
  await go(page, await addRecipe(page));
  await button(page, 'Weiter').click();
  await button(page, 'Timer 5 Min.').click();
  await understood(page);
  await page.clock.runFor(4 * 60_000);
  expect(await strikes()).toBe(0);
  await page.clock.runFor(70_000);
  await expect(alarm(page)).toBeVisible();
  const early = await strikes();
  expect(early).toBeGreaterThan(0);
  await page.clock.runFor(60_000);
  const all = await strikes();
  expect(all).toBeGreaterThan(early);
  await page.clock.runFor(60_000);
  expect(await strikes()).toBe(all);
  await expect(alarm(page)).toContainText('Abgelaufen vor');

  await alarm(page).getByRole('button', { name: '+ 1 Minute' }).click();
  await page.clock.runFor(63_000);
  await alarm(page).getByRole('button', { name: 'Ausschalten' }).click();
  const off = await strikes();
  expect(off).toBeGreaterThan(all);
  await page.clock.runFor(10_000);
  expect(await strikes()).toBe(off);
});
