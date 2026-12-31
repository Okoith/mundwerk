import { type Page, expect, test } from '@playwright/test';
import { expectUsable } from './helpers.ts';

const unique = () => Array.from({ length: 6 }, () => 'bcdfghjkmnpqrstvwxz'[Math.floor(Math.random() * 19)]).join('');

async function addRecipe(page: Page, title: string, tags: string[]) {
  await page.evaluate(
    async (recipe) => {
      const reply = await fetch(`/api/recipes/${crypto.randomUUID()}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseVersion: null, recipe }),
      });
      if (!reply.ok) throw new Error(await reply.text());
    },
    { title, description: '', minutes: null, basePortions: 4, tags, coverImageId: null, steps: [], ingredients: [] },
  );
}

test('rename, merge and remove a category', async ({ page }) => {
  await page.goto('/');
  const [word, red, blue] = [unique(), `a${unique()}`, `b${unique()}`];
  await addRecipe(page, `${word} eins`, [red]);
  await addRecipe(page, `${word} zwei`, [red, blue]);
  await page.goto('/verwaltung');
  await page.getByRole('link', { name: /^Kategorien/ }).click();
  const row = (name: string) => page.getByRole('listitem').filter({ has: page.getByRole('heading').getByText(name, { exact: true }) });
  await expect(row(red)).toContainText('2 Rezepte');
  await row(red).getByRole('button').click();
  await expectUsable(page);

  // A free name.
  const green = `c${unique()}`;
  await expect(page.getByLabel('Kategorie', { exact: true })).toHaveAttribute('autocorrect', 'on');
  await expect(page.getByLabel('Kategorie', { exact: true })).not.toHaveAttribute('autocomplete');
  await page.getByLabel('Kategorie', { exact: true }).fill(green);
  await page.getByRole('button', { name: 'Umbenennen' }).click();
  await expect(page.getByRole('status').first()).toHaveText(`„${red}“ heißt jetzt „${green}“.`);
  await expect(row(red).getByRole('button')).toHaveCount(0);

  // A taken one, however it is written.
  await row(green).getByRole('button').click();
  await page.getByLabel('Kategorie', { exact: true }).fill(blue.toUpperCase());
  await page.getByRole('button', { name: 'Umbenennen' }).click();
  const question = page.getByRole('alertdialog');
  await expect(question).toContainText(`„${blue}“ gibt es schon.`);
  await expect(question).toContainText('Betroffen: 2 Rezepte.');
  await expectUsable(page);
  await question.getByRole('button', { name: 'Zusammenlegen' }).click();
  await expect(row(blue)).toContainText('2 Rezepte');
  await expect(row(green).getByRole('button')).toHaveCount(0);

  await row(blue).getByRole('button').click();
  await page.getByRole('button', { name: 'Entfernen', exact: true }).click();
  await expect(question).toContainText('Die Rezepte bleiben');
  await question.getByRole('button', { name: 'Kategorie entfernen' }).click();
  await expect(row(blue).getByRole('button')).toHaveCount(0);
  await page.goto(`/suche?q=${word}`);
  await expect(page.getByText('2 Rezepte', { exact: true })).toBeVisible();
});
