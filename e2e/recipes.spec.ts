import { type Locator, type Page, expect, test } from '@playwright/test';
import { createUser, expectUsable, login, newName, otherPhone } from './helpers.ts';

const newTitle = (name = 'Mondsuppe') => `${name} ${Math.random().toString(36).slice(2, 8)}`;
const bar = (page: Page) => page.getByRole('alertdialog');
const title = (page: Page) => page.getByLabel('Gericht', { exact: true });
const save = (page: Page) => page.getByRole('button', { name: 'Speichern' }).click();
const step = (page: Page, number: number) => page.getByLabel(`Schritt ${number}`, { exact: true });

async function stepTexts(page: Page) {
  return page.locator('ol textarea').evaluateAll((fields) => fields.map((field) => (field as HTMLTextAreaElement).value));
}

/** Creates a recipe without the editor and opens it. */
async function createRecipe(page: Page, changes = {}) {
  const recipe = {
    title: newTitle(),
    description: '',
    minutes: 40,
    basePortions: 4,
    tags: [],
    ingredients: [{ amount: 500, unit: 'g', name: 'Mondkartoffeln' }],
    steps: ['Eins', 'Zwei', 'Drei', 'Vier'].map((text) => ({ text })),
    ...changes,
  };
  const id = crypto.randomUUID();
  const origin = new URL(test.info().project.use.baseURL!).origin;
  const put = async (more = {}, baseVersion: string | null = null) => {
    const response = await page.request.put(`/api/recipes/${id}`, {
      headers: { Origin: origin },
      data: { baseVersion, recipe: { ...recipe, ...more } },
    });
    expect(response.status()).toBe(200);
    return response.json();
  };
  const { updatedAt } = await put();
  await page.goto(`/rezepte/${id}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(recipe.title);
  return { id, title: recipe.title, updatedAt, put };
}

const edit = async (page: Page) => {
  await page.getByRole('link', { name: 'Rezept bearbeiten' }).click();
  await expect(title(page)).toBeVisible();
};

test('write a recipe, change the portions, edit it', async ({ page }) => {
  const problems: string[] = [];
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  await page.goto('/');
  await page.getByRole('link', { name: 'Neu', exact: true }).click();
  await page.getByRole('link', { name: 'Lieber selbst schreiben' }).click();
  await expectUsable(page);

  await save(page);
  await expect(page.getByRole('alert')).toHaveText('Trag noch ein, wie das Gericht heißt.');
  await expect(title(page)).toBeFocused();

  const name = newTitle();
  await title(page).fill(name);
  await page.getByLabel('Beschreibung').fill('Von Oma Testine.\n\nSchmeckt am zweiten Tag besser.');
  await page.getByLabel('Dauer in Minuten').fill('40');
  await page.getByRole('button', { name: 'Vegetarisch' }).click();
  await page.getByRole('button', { name: '+ Eigene' }).click();
  await page.getByLabel('Neue Kategorie').fill('schnell');
  await page.getByRole('button', { name: 'Hinzufügen', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Schnell', exact: true })).toHaveAttribute('aria-pressed', 'true');

  await expect(page.getByLabel('Menge der Zutat 1')).toHaveAttribute('inputmode', 'decimal');
  await page.getByLabel('Menge der Zutat 1').fill('0,5');
  await page.getByLabel('Einheit der Zutat 1').selectOption('kg');
  await page.getByLabel('Zutat 1', { exact: true }).fill('Mondkartoffeln');
  await page.getByRole('button', { name: '+ Zutat' }).click();
  await expect(page.getByLabel('Menge der Zutat 2')).toBeFocused();
  await page.getByLabel('Zutat 2', { exact: true }).fill('Sternenstaub');
  await step(page, 1).fill('Alles kochen.');
  await page.getByRole('button', { name: '+ Schritt' }).click();
  await expect(step(page, 2)).toBeFocused();
  await step(page, 2).fill('Umrühren.');
  await expectUsable(page);

  await page.getByLabel('Menge der Zutat 2').fill('viel');
  await save(page);
  await expect(page.getByRole('alert')).toContainText('„viel“ ist keine Zahl');
  await expect(page.getByLabel('Menge der Zutat 2')).toBeFocused();
  await page.getByLabel('Menge der Zutat 2').fill('');
  await save(page);

  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
  await expect(page.getByText('Gespeichert. Die Familie kann es jetzt nachkochen.')).toBeVisible();
  await expect(page.getByText('Von dir · 40 Minuten')).toBeVisible();
  await expect(page.getByText('Von Oma Testine. Schmeckt am zweiten Tag besser.')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Kategorien' }).getByRole('listitem')).toHaveText(['Schnell', 'Vegetarisch']);
  await expect(page.getByText('0,5 kg')).toBeVisible();
  await expect(page.getByText('etwas')).toBeVisible();
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Kochmodus|Variante/ })).toHaveCount(0);
  await expectUsable(page);

  const more = page.getByRole('button', { name: 'Eine Portion mehr' });
  await more.click({ force: true });
  await expect(page.getByText('625 g')).toBeVisible();
  for (let count = 0; count < 20; count += 1) await more.click({ force: true });
  await expect(page.getByText('2,5 kg')).toBeVisible();
  for (let count = 0; count < 25; count += 1) await page.getByRole('button', { name: 'Eine Portion weniger' }).click({ force: true });
  await expect(page.getByText('125 g')).toBeVisible();

  await edit(page);
  await expect(page.getByLabel('Menge der Zutat 1')).toHaveValue('0,5');
  await page.getByLabel('Menge der Zutat 1').fill('0.75');
  await page.getByLabel('Menge der Zutat 2').fill('1 1/2');
  await save(page);
  await expect(page.getByText('0,75 kg')).toBeVisible();
  await expect(page.getByText('1,5 g')).toBeVisible();

  await page.getByRole('link', { name: 'Start', exact: true }).click();
  await expect(page.getByRole('main').getByRole('listitem').filter({ hasText: name })).toBeVisible();
  await expectUsable(page);
  expect(problems).toEqual([]);
});

test('without recipes the start page leads to the first one', async ({ page }) => {
  await page.route('**/api/recipes', (route) => route.fulfill({ json: [] }));
  await page.goto('/');
  await page.getByRole('link', { name: 'Erstes Rezept erzählen' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Erzähl mir dein Rezept');
});

test('move steps with the arrows, remove one and get it back', async ({ page }) => {
  await createRecipe(page);
  await edit(page);
  const up = page.getByRole('button', { name: 'Schritt 2 nach oben' });
  await up.click();
  expect(await stepTexts(page)).toEqual(['Zwei', 'Eins', 'Drei', 'Vier']);
  await expect(page.getByRole('button', { name: 'Schritt 1 nach oben' })).toBeFocused();
  await page.getByRole('button', { name: 'Schritt 3 nach unten' }).click();
  expect(await stepTexts(page)).toEqual(['Zwei', 'Eins', 'Vier', 'Drei']);
  await page.getByRole('button', { name: 'Schritt 2 entfernen' }).click();
  expect(await stepTexts(page)).toEqual(['Zwei', 'Vier', 'Drei']);
  await expectUsable(page);
  await page.getByRole('button', { name: 'Zurückholen' }).click();
  expect(await stepTexts(page)).toEqual(['Zwei', 'Eins', 'Vier', 'Drei']);
  await save(page);
  await expect(page.getByRole('main').locator('ol li p')).toHaveText(['Zwei', 'Eins', 'Vier', 'Drei']);
});

test('drag a step with the finger, the page only scrolls at the edge', async ({ page }) => {
  await createRecipe(page, { steps: Array.from({ length: 14 }, (_, index) => ({ text: `Nummer ${index + 1}` })) });
  await edit(page);
  const main = page.getByRole('main');
  const scrollTop = () => main.evaluate((element) => element.scrollTop);
  const handle = page.getByRole('button', { name: 'Schritt 1 ziehen' });
  await handle.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  const box = (await handle.boundingBox())!;
  const area = (await main.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const finger = await page.context().newCDPSession(page);
  const touch = (type: string, position?: number) =>
    finger.send('Input.dispatchTouchEvent', {
      type: type as 'touchStart',
      touchPoints: position === undefined ? [] : [{ x, y: position }],
    });

  const before = await scrollTop();
  await touch('touchStart', y);
  for (let move = 1; move <= 5; move += 1) await touch('touchMove', y - move * 4);
  await page.waitForTimeout(150);
  expect(await scrollTop(), 'the page stays put under the finger').toBe(before);

  await touch('touchMove', area.y + area.height - 10);
  await expect.poll(scrollTop).toBeGreaterThan(before + 300);
  await expect.poll(() => main.evaluate((element) => element.scrollHeight - element.clientHeight - element.scrollTop)).toBeLessThan(2);
  await touch('touchEnd');
  const texts = await stepTexts(page);
  expect(texts).toHaveLength(14);
  expect(texts[0]).toBe('Nummer 2');
  expect(texts.indexOf('Nummer 1')).toBeGreaterThan(3);
  expect(await page.locator('ol li').evaluateAll((items) => items.some((item) => (item as HTMLElement).style.transform))).toBe(false);
});

test('a drag that the system interrupts changes nothing', async ({ page }) => {
  await createRecipe(page);
  await edit(page);
  const handle = page.getByRole('button', { name: 'Schritt 1 ziehen' });
  await handle.scrollIntoViewIfNeeded();
  const box = (await handle.boundingBox())!;
  const finger = await page.context().newCDPSession(page);
  await finger.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + 20, y: box.y + 20 }] });
  await finger.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: box.x + 20, y: box.y + 200 }] });
  await page.waitForTimeout(50);
  await finger.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  expect(await stepTexts(page)).toEqual(['Eins', 'Zwei', 'Drei', 'Vier']);
});

test('unsaved input survives a reload and an expired session, but not discarding', async ({ page, context }) => {
  await page.goto('/neu/schreiben');
  const name = newTitle();
  await title(page).fill(name);
  await step(page, 1).fill('Mitten im Sa');
  await page.reload();
  await expect(title(page)).toHaveValue(name);
  await expect(step(page, 1)).toHaveValue('Mitten im Sa');
  await expect(page.getByText('Deine Eingaben vom letzten Mal sind noch da.')).toBeVisible();

  // Otherwise the shopping list notices it before the tap does.
  await page.waitForLoadState('networkidle');
  const cookies = await context.cookies();
  await context.clearCookies();
  await save(page);
  await expect(page.getByRole('button', { name: 'Anmelden' })).toBeVisible();
  await context.addCookies(cookies);
  await page.reload();
  await expect(title(page)).toHaveValue(name);

  await page.getByRole('button', { name: 'Abbrechen' }).click();
  await expectUsable(page);
  await bar(page).getByRole('button', { name: 'Weiter bearbeiten' }).click();
  await expect(title(page)).toHaveValue(name);
  await page.getByRole('button', { name: 'Abbrechen' }).click();
  await bar(page).getByRole('button', { name: 'Verwerfen' }).click();
  await expect(page).toHaveURL('/');
  await page.goto('/neu/schreiben');
  await expect(title(page)).toHaveValue('');
  await page.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(page).toHaveURL('/');
});

test('another account on the same phone sees neither the input nor an edit button', async ({ page, browser, baseURL }) => {
  const user = newName();
  const startPassword = await createUser(page, user);
  const recipe = await createRecipe(page);
  const phone = await otherPhone(browser, page, baseURL!);
  await phone.goto('/neu/schreiben');
  await login(phone, user, startPassword);
  await phone.getByLabel('Neues Passwort', { exact: true }).fill('pfannkuchen-1');
  await phone.getByLabel('Neues Passwort wiederholen', { exact: true }).fill('pfannkuchen-1');
  await phone.getByRole('button', { name: 'Passwort speichern' }).click();
  await title(phone).fill('Geheimsuppe');

  await phone.context().addCookies(await page.context().cookies());
  await phone.reload();
  await expect(title(phone)).toHaveValue('');

  await phone.context().clearCookies();
  await phone.goto(`/rezepte/${recipe.id}/bearbeiten`);
  await login(phone, user, 'pfannkuchen-1');
  await expect(phone.getByText('Dieses Rezept kannst du nicht ändern')).toBeVisible();
  await phone.getByRole('link', { name: 'Zum Rezept' }).click();
  await expect(phone.getByRole('heading', { level: 1 })).toHaveText(recipe.title);
  await expect(phone.getByRole('link', { name: 'Rezept bearbeiten' })).toHaveCount(0);
  await phone.goto('/neu/schreiben');
  await expect(title(phone)).toHaveValue('Geheimsuppe');
  await phone.context().close();
});

test('a conflict keeps the input and lets the person decide', async ({ page }) => {
  const recipe = await createRecipe(page);
  await edit(page);
  await title(page).fill(`${recipe.title} meine`);
  await recipe.put({ title: `${recipe.title} andere` }, recipe.updatedAt);
  await save(page);
  await expect(bar(page)).toContainText('Es wurde nichts überschrieben');
  await expectUsable(page);
  await bar(page).getByRole('link', { name: 'Andere Fassung ansehen' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${recipe.title} andere`);

  await edit(page);
  await expect(title(page)).toHaveValue(`${recipe.title} meine`);
  await save(page);
  await bar(page).getByRole('button', { name: 'Durch meine Fassung ersetzen' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${recipe.title} meine`);
});

test('tapping twice and a lost answer still make one recipe', async ({ page }) => {
  const name = newTitle();
  const saved = async () => (await (await page.request.get('/api/recipes')).json()).filter((recipe: { title: string }) => recipe.title.startsWith(name));
  await page.goto('/neu/schreiben');
  await title(page).fill(name);
  // The request arrives, the answer does not.
  await page.route('**/api/recipes/*', async (route) => {
    await route.fetch();
    await route.abort();
  });
  await page.getByRole('button', { name: 'Speichern' }).dblclick();
  await expect(page.getByRole('alert')).toContainText('Keine Verbindung');
  expect(await saved()).toHaveLength(1);

  await page.unroute('**/api/recipes/*');
  await title(page).fill(`${name} doch anders`);
  await save(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${name} doch anders`);
  expect(await saved()).toHaveLength(1);
});

test('input that had been saved before the app was closed does not come back', async ({ page }) => {
  const name = newTitle();
  await page.goto('/neu/schreiben');
  await title(page).fill(name);
  await page.route('**/api/recipes/*', async (route) => {
    await route.fetch();
    await route.abort();
  });
  await save(page);
  await expect(page.getByRole('alert')).toContainText('Keine Verbindung');
  await page.unroute('**/api/recipes/*');
  await page.reload();
  await expect(page.getByText(`„${name}“ war schon gespeichert.`)).toBeVisible();
  await expect(title(page)).toHaveValue('');
});

test('delete a recipe and restore it from the trash', async ({ page }) => {
  const recipe = await createRecipe(page);
  await edit(page);
  await page.getByRole('button', { name: 'Rezept löschen' }).click();
  await expect(bar(page)).toContainText('Rezept für alle löschen?');
  await bar(page).getByRole('button', { name: 'Löschen' }).click();
  await expect(page.getByText('Rezept gelöscht.')).toBeVisible();
  await page.goto(`/rezepte/${recipe.id}`);
  await expect(page.getByRole('alert')).toHaveText('Dieses Rezept gibt es nicht mehr.');

  await page.goto('/verwaltung');
  await page.getByRole('link', { name: /Papierkorb/ }).click();
  await expect(page.getByRole('listitem').filter({ hasText: recipe.title })).toContainText('Noch 30 Tage');
  await expectUsable(page);
  await page.getByRole('button', { name: `${recipe.title} wiederherstellen` }).click();
  await expect(page.getByRole('status').filter({ hasText: 'ist wieder für alle da' })).toBeVisible();
  await page.goto(`/rezepte/${recipe.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(recipe.title);
});

test('input for a recipe that someone deleted can become a new one', async ({ page, baseURL }) => {
  const recipe = await createRecipe(page);
  await edit(page);
  await title(page).fill(`${recipe.title} gerettet`);
  await page.request.delete(`/api/recipes/${recipe.id}`, { headers: { Origin: baseURL! } });
  await page.reload();
  await expect(title(page)).toHaveValue(`${recipe.title} gerettet`);
  await save(page);
  await bar(page).getByRole('button', { name: 'Als neues Rezept speichern' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${recipe.title} gerettet`);
  expect(page.url()).not.toContain(recipe.id);
});

test('very long titles, ingredients and words stay inside', async ({ page }) => {
  const word = 'Donaudampfschifffahrtskapitänsmützensuppe'.repeat(2);
  const recipe = await createRecipe(page, {
    title: `${word} ${Math.random()}`,
    description: `${word}\n${'x'.repeat(200)}`,
    tags: ['Überbackenesundgratinier'],
    ingredients: [
      { amount: 99999.999, unit: 'Packung', name: word },
      { amount: 12.345, unit: 'Scheibe', name: 'Sehr lange Beschreibung einer Zutat, die über mehrere Zeilen geht' },
    ],
    steps: [{ text: word.repeat(3) }],
  });
  await expectUsable(page);
  await edit(page);
  await expectUsable(page);
  await page.goto('/');
  await expect(page.getByRole('main').getByRole('listitem').filter({ hasText: recipe.title })).toBeVisible();
  await expectUsable(page);
});

test('each step shows what it needs, for the chosen portions', async ({ page }) => {
  await createRecipe(page, {
    ingredients: [
      { amount: 500, unit: 'g', name: 'Kartoffeln' },
      { amount: 2, unit: 'Stück', name: 'Zwiebeln' },
      { amount: null, unit: 'g', name: 'Salz' },
      { amount: 1, unit: 'Bund', name: 'Lauch' },
    ],
    steps: ['Zwiebeln würfeln.', 'Kartoffel und Zwiebeln mit Salz 10 bis 15 Minuten kochen.', 'Mit Schnittlauch servieren.'].map((text) => ({ text })),
  });
  const extras = (number: number) => page.getByRole('list', { name: `Zutaten und Zeiten zu Schritt ${number}` }).getByRole('listitem');
  await expect(extras(1)).toHaveText(['Zwiebeln']);
  await expect(extras(2)).toHaveText(['500 g Kartoffeln', 'Zwiebeln', 'Salz', '10 bis 15 Minuten']);
  await expect(extras(3)).toHaveCount(0);
  await page.getByRole('button', { name: 'Eine Portion mehr' }).click();
  await expect(extras(2).first()).toHaveText('625 g Kartoffeln');
  await expectUsable(page);
});

test('an empty description takes no space, a draft of an older app keeps its "from"', async ({ page }) => {
  const recipe = await createRecipe(page, { description: 'Erste Zeile\nZweite Zeile' });
  await expect(page.getByText('Erste Zeile Zweite Zeile')).toBeVisible();
  await edit(page);
  await page.getByLabel('Beschreibung').fill('');
  await save(page);
  await expect(page.getByText('Änderungen gespeichert.')).toBeVisible();
  await expect(page.getByText('Erste Zeile')).toHaveCount(0);

  await edit(page);
  await title(page).fill('Angefangen');
  await page.evaluate((id) => {
    const key = Object.keys(localStorage).find((name) => name.endsWith(id))!;
    const draft = JSON.parse(localStorage.getItem(key)!);
    delete draft.form.description;
    draft.form.origin = 'Oma';
    localStorage.setItem(key, JSON.stringify(draft));
  }, recipe.id);
  await page.reload();
  await expect(title(page)).toHaveValue('Angefangen');
  await expect(page.getByLabel('Beschreibung')).toHaveValue('Von Oma');
});

test('the keyboard may suggest and correct words, and nothing looks like a field for a contact', async ({ page }) => {
  await page.goto('/neu/schreiben');
  await page.getByRole('button', { name: '+ Eigene' }).click();
  const fields = ['Gericht', 'Beschreibung', 'Zutat 1', 'Schritt 1', 'Neue Kategorie'].map((name) => page.getByLabel(name, { exact: true }));
  await expect(title(page)).toHaveAttribute('placeholder', 'z. B. Kürbiscurry');
  const check = async (field: Locator) => {
    await expect(field).toHaveAttribute('autocorrect', 'on');
    await expect(field).toHaveAttribute('autocapitalize', 'sentences');
    await expect(field).toHaveAttribute('spellcheck', 'true');
    const all = await field.evaluate((element) => [...element.attributes].map(({ name, value }) => `${name}=${value}`).join(' '));
    expect(all).not.toMatch(/(^| )autocomplete=|\bname\b/i);
  };
  for (const field of fields) await check(field);
  await page.goto('/einkauf');
  await check(page.getByLabel('Eigener Eintrag'));
});
