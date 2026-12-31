import { type Page, expect, test } from '@playwright/test';
import { expectUsable } from './helpers.ts';

const unique = () => Array.from({ length: 6 }, () => 'bcdfghjkmnpqrstvwxz'[Math.floor(Math.random() * 19)]).join('');

/** Through the app's own interface, the editor has tests of its own. */
async function addRecipe(page: Page, title: string, more: { tags?: string[]; ingredients?: string[] } = {}): Promise<string> {
  const { tags = [], ingredients = [] } = more;
  const id = await page.evaluate(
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
    { title, description: '', minutes: null, basePortions: 4, tags, coverImageId: null, steps: [], ingredients: ingredients.map((name) => ({ amount: null, unit: 'g', name })) },
  );
  return id;
}

const main = (page: Page) => page.locator('main');
const field = (page: Page) => page.getByRole('searchbox', { name: 'Gericht oder Zutat suchen' });
const cards = (page: Page) => page.getByRole('listitem');

test('search while typing, and find everything as it was when coming back', async ({ page }) => {
  await page.goto('/');
  const word = unique();
  for (let number = 1; number <= 6; number += 1) await addRecipe(page, `${word}kuchen ${number}`, { ingredients: ['Käse'], tags: ['Testkuchen'] });
  await page.getByRole('link', { name: 'Gericht oder Zutat suchen' }).click();
  await expect(page.getByRole('button', { name: 'Testkuchen' })).toBeAttached();
  await expect(field(page)).toBeFocused();
  await expectUsable(page);
  await field(page).pressSequentially(`${word.toUpperCase()}KU kaese`);
  await expect(page.getByText('6 Rezepte', { exact: true })).toBeVisible();
  await expectUsable(page);

  const target = page.getByRole('link', { name: `${word}kuchen 2` });
  await target.scrollIntoViewIfNeeded();
  const position = await main(page).evaluate((element) => element.scrollTop);
  expect(position).toBeGreaterThan(100);
  await target.click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${word}kuchen 2`);
  expect(await main(page).evaluate((element) => element.scrollTop)).toBe(0);

  // Also with a detour through the editor.
  await page.getByRole('link', { name: 'Rezept bearbeiten' }).click();
  await page.getByRole('button', { name: 'Abbrechen' }).click();
  await page.getByRole('link', { name: 'Zurück zur Suche' }).click();
  await expect(field(page)).toHaveValue(`${word.toUpperCase()}KU kaese`);
  await expect(target).toBeVisible();
  expect(Math.abs((await main(page).evaluate((element) => element.scrollTop)) - position)).toBeLessThan(3);

  await page.getByRole('button', { name: 'Suche leeren' }).click();
  await expect(field(page)).toBeFocused();
  await field(page).fill(`${word}"%*xyz`);
  await expect(page.getByText('Nichts gefunden')).toBeVisible();
  await expectUsable(page);
});

test('a search without a network says so and can be repeated', async ({ page }) => {
  await page.goto('/suche');
  await page.route('**/api/search*', (route) => route.abort());
  await field(page).fill(unique());
  await expect(page.getByRole('alert')).toContainText('Keine Verbindung');
  await page.unroute('**/api/search*');
  await page.getByRole('button', { name: 'Noch einmal versuchen' }).click();
  await expect(page.getByText('Nichts gefunden')).toBeVisible();
});

test('only recipes with all chosen categories, still chosen when coming back', async ({ page }) => {
  await page.goto('/');
  const [word, red, blue, green] = [unique(), unique(), unique(), unique()];
  await addRecipe(page, `${word} beide`, { tags: [red, blue] });
  await addRecipe(page, `${word} rot`, { tags: [red] });
  await addRecipe(page, `${word} anders`, { tags: [green] });
  await page.reload();
  const chip = (name: string) => page.getByRole('group', { name: 'Kategorien' }).getByRole('button', { name, exact: true });
  await expect(chip('Alle')).toHaveAttribute('aria-pressed', 'true');
  await expectUsable(page);
  await chip(red).click();
  await expect(cards(page)).toContainText([`${word} rot`, `${word} beide`]);
  await chip(blue).click();
  await expect(cards(page)).toContainText([`${word} beide`]);

  await page.getByRole('link', { name: `${word} beide` }).click();
  await page.getByRole('link', { name: 'Zurück zum Start' }).click();
  await expect(chip(red)).toHaveAttribute('aria-pressed', 'true');
  await expect(chip(blue)).toHaveAttribute('aria-pressed', 'true');
  await expect(cards(page)).toContainText([`${word} beide`]);

  await chip(green).click();
  await expect(page.getByText('Alles auf einmal gibt es noch nicht')).toBeVisible();
  await expectUsable(page);
  await page.getByRole('button', { name: 'Alle Rezepte zeigen' }).click();
  await expect(chip('Alle')).toHaveAttribute('aria-pressed', 'true');
  await expect(cards(page).filter({ hasText: word })).toHaveCount(3);
});

test('categories in the search, alone and together with text', async ({ page }) => {
  await page.goto('/');
  const [word, red, blue] = [unique(), unique(), unique()];
  await addRecipe(page, `${word} beide`, { tags: [red, blue] });
  const id = await addRecipe(page, `${word} rot`, { tags: [red] });
  await addRecipe(page, `${unique()} auch rot`, { tags: [red] });
  const chip = (name: string) => page.getByRole('group', { name: 'Kategorien' }).getByRole('button', { name, exact: true });

  // From a category in the recipe.
  await page.goto(`/rezepte/${id}`);
  await expect(page.getByRole('link', { name: red, exact: true })).toBeVisible();
  await expectUsable(page);
  await page.getByRole('link', { name: red, exact: true }).click();
  await expect(chip(red)).toHaveAttribute('aria-pressed', 'true');
  await expect(chip(red)).toBeInViewport({ ratio: 1 });
  await expect(field(page)).not.toBeFocused();
  await expect(cards(page)).toHaveCount(3);
  await expectUsable(page);

  // A quick tap right after typing must not lose one of them.
  await field(page).fill(word);
  await chip(blue).click();
  await expect(cards(page)).toContainText([`${word} beide`]);
  await page.getByRole('link', { name: `${word} beide` }).click();
  await page.getByRole('link', { name: 'Zurück zur Suche' }).click();
  await expect(field(page)).toHaveValue(word);
  for (const name of [red, blue]) await expect(chip(name)).toHaveAttribute('aria-pressed', 'true');
  await expect(cards(page)).toContainText([`${word} beide`]);

  await chip(blue).click();
  await expect(cards(page)).toContainText([`${word} rot`, `${word} beide`]);
  await field(page).fill(unique());
  await expect(page.getByText(`Gesucht wurde nur in ${red}.`)).toBeVisible();
  await expectUsable(page);
  await page.getByRole('button', { name: 'In allen Kategorien suchen' }).click();
  await expect(chip('Alle')).toHaveAttribute('aria-pressed', 'true');

  // From another page the menu starts again.
  await page.getByRole('link', { name: 'Gemerkt', exact: true }).click();
  await page.getByRole('link', { name: 'Suche', exact: true }).click();
  await expect(field(page)).toHaveValue('');
});

const position = (page: Page) => main(page).evaluate((element) => element.scrollTop);
const scrollDown = async (page: Page) => {
  await main(page).evaluate((element) => element.scrollTo(0, 250));
  await expect.poll(() => position(page)).toBeGreaterThan(100);
};

test('the open page of the menu scrolls to the top and keeps search and categories', async ({ page }) => {
  await page.goto('/');
  const [word, tag] = [unique(), unique()];
  for (let number = 1; number <= 7; number += 1) {
    const id = await addRecipe(page, `${word} ${number}`, { tags: [tag], ingredients: ['Mehl', 'Zucker', 'Salz', 'Eier', 'Milch', 'Butter'].map((name) => `${word}${name}`) });
    await page.evaluate(async (id) => {
      await fetch(`/api/favorites/${id}`, { method: 'PUT' });
      await fetch(`/api/shopping/recipes/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{"portions":4}' });
    }, id);
  }
  const menu = (name: string | RegExp) => page.getByRole('navigation', { name: 'Hauptmenü' }).getByRole('link', { name });

  await page.goto(`/suche?q=${word}&kategorie=${tag}`);
  await expect(cards(page)).toHaveCount(7);
  await scrollDown(page);
  await menu('Suche').click();
  await expect.poll(() => position(page)).toBe(0);
  await expect(field(page)).toHaveValue(word);
  await expect(page).toHaveURL(`/suche?q=${word}&kategorie=${tag}`);
  await expect(cards(page)).toHaveCount(7);

  await page.goto(`/?kategorie=${tag}`);
  await expect(cards(page)).toHaveCount(7);
  await scrollDown(page);
  await menu('Start').click();
  await expect.poll(() => position(page)).toBe(0);
  await expect(page).toHaveURL(`/?kategorie=${tag}`);

  for (const [path, name] of [['/einkauf', /^Einkauf/], ['/gemerkt', 'Gemerkt']] as const) {
    await page.goto(path);
    await expect(page.getByText(path === '/einkauf' ? `${word}Zucker` : `${word} 7`).first()).toBeVisible();
    await scrollDown(page);
    await menu(name).click();
    await expect.poll(() => position(page)).toBe(0);
    await expect(page).toHaveURL(path);
  }
});

test('without animations for those who do not want them', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const word = unique();
  for (let number = 1; number <= 6; number += 1) await addRecipe(page, `${word} ${number}`);
  await page.goto(`/suche?q=${word}`);
  await expect(cards(page)).toHaveCount(6);
  await scrollDown(page);
  // Within the same task, an animation would have moved nothing yet.
  const after = await page.evaluate(() => {
    document.querySelector<HTMLElement>('nav a[href="/suche"]')!.click();
    return document.querySelector('main')!.scrollTop;
  });
  expect(after).toBe(0);
});

test('mark a recipe and find it again', async ({ page }) => {
  await page.goto('/');
  const title = `Lieblingsbrei ${unique()}`;
  const id = await addRecipe(page, title);
  await page.goto(`/rezepte/${id}`);
  const heart = page.getByRole('button', { name: 'Merken' });
  await page.route('**/api/favorites/*', (route) => route.abort());
  await heart.click();
  await expect(page.getByText('Keine Verbindung')).toBeVisible();
  await expect(heart).toHaveAttribute('aria-pressed', 'false');
  await page.unroute('**/api/favorites/*');
  const saved = page.waitForResponse('**/api/favorites/*');
  await heart.click();
  await expect(heart).toHaveAttribute('aria-pressed', 'true');
  await saved;
  await expectUsable(page);

  await page.getByRole('link', { name: 'Gemerkt' }).click();
  await page.getByRole('link', { name: title }).click();
  await expect(heart).toHaveAttribute('aria-pressed', 'true');
  const removed = page.waitForResponse('**/api/favorites/*');
  await heart.click();
  await removed;
  await page.getByRole('link', { name: 'Zurück zu Gemerkt' }).click();
  await expect(page.getByRole('link', { name: title })).toHaveCount(0);
});

test('ingredients are suggested, but free text stays', async ({ page }) => {
  await page.goto('/neu/schreiben');
  const name = page.getByLabel('Zutat 1', { exact: true });
  const list = page.getByRole('listbox');
  const options = list.getByRole('option');
  await name.pressSequentially('Porr');
  await expect(options.first()).toHaveText('LauchPorree');
  await expectUsable(page);
  await options.first().click();
  await expect(name).toHaveValue('Lauch');
  await expect(name).toBeFocused();
  await expect(list).toHaveCount(0);

  await name.fill('zw');
  await expect(options.first()).toHaveText('Zwiebel');
  await expect(list).toBeInViewport({ ratio: 1 });
  await name.press('ArrowDown');
  await expect(options.first()).toHaveAttribute('aria-selected', 'true');
  await name.press('Enter');
  await expect(name).toHaveValue('Zwiebel');

  await name.fill('zw');
  await expect(list).toBeVisible();
  await name.press('Escape');
  await expect(list).toHaveCount(0);
  await name.fill('Zwiebelchen aus Omas Garten');
  await name.press('Enter');
  await page.getByLabel('Gericht', { exact: true }).click();
  await expect(list).toHaveCount(0);
  await expect(name).toHaveValue('Zwiebelchen aus Omas Garten');
});
