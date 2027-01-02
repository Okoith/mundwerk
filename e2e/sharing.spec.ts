import { randomUUID } from 'node:crypto';
import { type Browser, type Page, expect, test } from '@playwright/test';
import { admin } from '../playwright.config.ts';
import { becomeNewPerson, expectUsable } from './helpers.ts';

const heading = (page: Page) => page.getByRole('heading', { level: 1 });
const box = (page: Page, name: string | RegExp) => page.getByRole('checkbox', { name });
const people = (page: Page, title: string) => page.getByRole('list', { name: title, exact: true }).getByRole('listitem');

/** A second person with a phone of the same size. */
async function secondPerson(browser: Browser, page: Page, baseURL: string) {
  const context = await browser.newContext({ baseURL, viewport: page.viewportSize(), storageState: admin.state, hasTouch: true, isMobile: true });
  const phone = await context.newPage();
  return { phone, name: await becomeNewPerson(phone) };
}

/** Right after something has moved, taps do not count. Nobody is as fast as this test. */
const look = (page: Page) => page.waitForTimeout(500);

async function note(page: Page, text: string) {
  const answer = page.waitForResponse('**/api/shopping/changes');
  await page.getByLabel('Eigener Eintrag').fill(text);
  await page.getByRole('button', { name: 'Dazu', exact: true }).click();
  expect((await answer).status()).toBe(200);
}

/** Without the taps, for what comes after. */
async function share(from: Page, to: Page, toName: string, baseURL: string) {
  const headers = { Origin: baseURL };
  const everyone = (await (await from.request.get('/api/shopping/people')).json()) as { id: string; name: string }[];
  await from.request.post('/api/shopping/invites', { headers, data: { userId: everyone.find(({ name }) => name === toName)!.id } });
  const { sharing } = await (await to.request.get('/api/shopping')).json();
  expect((await to.request.post(`/api/shopping/invites/${sharing.invitations[0].id}/accept`, { headers })).status()).toBe(200);
}

async function saveRecipe(page: Page, baseURL: string, title: string, names: string[]) {
  const id = randomUUID();
  const recipe = { title, description: '', minutes: null, basePortions: 4, tags: [], coverImageId: null, ingredients: names.map((name) => ({ amount: 100, unit: 'g', name })), steps: [] };
  expect((await page.request.put(`/api/recipes/${id}`, { headers: { Origin: baseURL }, data: { baseVersion: null, recipe } })).status()).toBe(200);
  return id;
}

test('ask, withdraw, ask again, say yes, shop together and stop again', async ({ page: anna, browser, baseURL }) => {
  const annaName = await becomeNewPerson(anna);
  const { phone: ben, name: benName } = await secondPerson(browser, anna, baseURL!);
  await anna.goto('/einkauf');
  await note(anna, 'Milch');
  await ben.goto('/einkauf');
  await note(ben, 'Brot');

  await anna.getByRole('link', { name: 'Gemeinsam einkaufen' }).click();
  await expect(heading(anna)).toHaveText('Gemeinsam einkaufen');
  await expect(anna.getByRole('button', { name: `${annaName} einladen` })).toHaveCount(0);
  await expectUsable(anna);
  await anna.getByRole('button', { name: `${benName} einladen` }).click();
  await expect(people(anna, 'Eingeladen, noch ohne Antwort')).toHaveText([new RegExp(benName)]);
  await expect(anna.getByRole('button', { name: `${benName} einladen` })).toHaveCount(0);
  await expectUsable(anna);

  const invitation = ben.getByRole('region', { name: `Einladung von ${annaName}` });
  await ben.goto('/');
  await expect(invitation).toBeVisible();
  await expectUsable(ben);
  await anna.getByRole('button', { name: `Einladung an ${benName} zurückziehen` }).click();
  await expect(anna.getByRole('button', { name: `${benName} einladen` })).toBeVisible();
  // Too late. The app says so, and the invitation disappears.
  await invitation.getByRole('button', { name: 'Annehmen' }).click();
  await expect(ben.getByText('Diese Einladung gilt nicht mehr. Frag nach einer neuen.')).toBeVisible();
  await expect(invitation).toHaveCount(0);

  await anna.getByRole('button', { name: `${benName} einladen` }).click();
  await expect(people(anna, 'Eingeladen, noch ohne Antwort')).toHaveCount(1);
  await ben.goto('/einkauf');
  await expect(invitation).toContainText('sehen und ändern alle alles');
  await look(ben);
  await expect(box(ben, 'Milch')).toHaveCount(0);
  await expectUsable(ben);
  await invitation.getByRole('button', { name: 'Annehmen' }).click();
  await expect(box(ben, 'Milch')).toBeVisible();
  await expect(box(ben, 'Brot')).toBeVisible();
  await expect(ben.getByRole('link', { name: `Gemeinsam mit ${annaName}` })).toBeVisible();
  await expect(invitation).toHaveCount(0);

  await look(ben);
  const ticked = ben.waitForResponse('**/api/shopping/changes');
  await box(ben, 'Milch').click();
  await ticked;
  await expect(ben.getByRole('list', { name: 'Erledigt' })).toHaveText('Milch');
  await anna.goto('/einkauf');
  // Who it was is said to the other one.
  await expect(anna.getByRole('list', { name: 'Erledigt' })).toHaveText(`Milch${benName}`);
  await look(anna);
  await expectUsable(anna);
  await anna.getByRole('button', { name: 'Liste leeren' }).click();
  await expect(anna.getByRole('alertdialog')).toContainText(`auch für ${benName}`);
  await anna.getByRole('button', { name: 'Liste behalten' }).click();

  await ben.getByRole('link', { name: `Gemeinsam mit ${annaName}` }).click();
  await expect(people(ben, 'Wer dabei ist')).toHaveText(['Du', annaName]);
  await ben.getByRole('button', { name: 'Teilen beenden' }).click();
  await expectUsable(ben);
  await ben.getByRole('button', { name: 'Weiter teilen' }).click();
  await ben.getByRole('button', { name: 'Teilen beenden' }).click();
  await ben.getByRole('alertdialog').getByRole('button', { name: 'Teilen beenden' }).click();
  await expect(people(ben, 'Wer dabei ist')).toHaveCount(0);
  await ben.getByRole('link', { name: 'Einkaufsliste' }).first().click();
  await expect(box(ben, 'Milch')).toBeChecked();
  await expect(ben.getByRole('link', { name: 'Gemeinsam einkaufen' })).toBeVisible();
  await note(ben, 'Nur für mich');
  await anna.reload();
  await expect(box(anna, 'Brot')).toBeVisible();
  await expect(anna.getByRole('link', { name: 'Gemeinsam einkaufen' })).toBeVisible();
  await expect(box(anna, 'Nur für mich')).toHaveCount(0);
  await ben.context().close();
});

test('whoever shares already is told what to do first', async ({ page: anna, browser, baseURL }) => {
  await becomeNewPerson(anna);
  const { phone: ben, name: benName } = await secondPerson(browser, anna, baseURL!);
  const { phone: cleo, name: cleoName } = await secondPerson(browser, anna, baseURL!);
  await share(anna, ben, benName, baseURL!);
  await cleo.goto('/einkauf/gemeinsam');
  await cleo.getByRole('button', { name: `${benName} einladen` }).click();
  await expect(people(cleo, 'Eingeladen, noch ohne Antwort')).toHaveCount(1);
  await ben.goto('/');
  const invitation = ben.getByRole('region', { name: `Einladung von ${cleoName}` });
  await invitation.getByRole('button', { name: 'Annehmen' }).click();
  await expect(invitation.getByRole('alert')).toContainText('Tippe dort erst auf „Teilen beenden“');
  await expectUsable(ben);
  await invitation.getByRole('button', { name: 'Ablehnen' }).click();
  await expect(invitation).toHaveCount(0);
  await cleo.reload();
  await expect(cleo.getByRole('button', { name: `${benName} einladen` })).toBeVisible();
  for (const phone of [ben, cleo]) await phone.context().close();
});

/** Two people on one list with many lines, both looking at it. */
async function inTheShop(anna: Page, browser: Browser, baseURL: string, lines: string[] = []) {
  const annaName = await becomeNewPerson(anna);
  const { phone: ben, name: benName } = await secondPerson(browser, anna, baseURL);
  await share(anna, ben, benName, baseURL);
  await change(anna, baseURL, ...lines.map(entry));
  await anna.goto('/einkauf');
  await ben.goto('/einkauf');
  for (const phone of [anna, ben]) await expect(phone.getByRole('checkbox')).toHaveCount(lines.length);
  await look(ben);
  return { annaName, ben, benName };
}

const entry = (text: string) => ({ id: randomUUID(), type: 'add', item: { id: `zeile-${text.replace(/\W/g, '-')}`, text } });
const tick = (text: string) => ({ id: randomUUID(), type: 'tick', key: `eigen:zeile-${text.replace(/\W/g, '-')}`, amounts: {} });
/** What a phone does that nobody looks at. */
const change = (page: Page, baseURL: string, ...changes: object[]) => page.request.post('/api/shopping/changes', { headers: { Origin: baseURL }, data: { changes } });
const done = (page: Page) => page.getByRole('list', { name: 'Erledigt', exact: true }).getByRole('listitem');
/** One look every five seconds. */
const soon = { timeout: 9000 };

test('in the shop both see what the other one has, without doing anything', async ({ page: anna, browser, baseURL }) => {
  const { ben, annaName, benName } = await inTheShop(anna, browser, baseURL!, ['Milch', 'Brot', 'Eier', 'Tee']);
  // At the same time, and one line both.
  const tap = async (phone: Page, ...names: string[]) => {
    for (const name of names) await box(phone, name).click();
  };
  await Promise.all([tap(anna, 'Milch', 'Tee'), tap(ben, 'Brot', 'Tee')]);
  for (const phone of [anna, ben]) await expect(done(phone)).toHaveCount(3, soon);
  await expect(done(anna).filter({ hasText: 'Brot' })).toHaveText(`Brot${benName}`, soon);
  await expect(done(ben).filter({ hasText: 'Milch' })).toHaveText(`Milch${annaName}`, soon);

  // Ben goes to the basement. Anna puts everything away meanwhile and writes down something new.
  const basement = ben.context();
  await ben.evaluate(() => navigator.serviceWorker.ready);
  await basement.setOffline(true);
  await look(ben);
  await box(ben, 'Eier').click();
  await ben.getByLabel('Eigener Eintrag').fill('Kerzen');
  await ben.getByRole('button', { name: 'Dazu', exact: true }).click();
  await expect(done(ben)).toHaveCount(4);
  await anna.getByRole('button', { name: 'Liste leeren' }).click();
  await anna.getByRole('alertdialog').getByRole('button', { name: 'Liste leeren' }).click();
  await expect(anna.getByText('Noch steht nichts drauf')).toBeVisible();
  await look(anna);
  await note(anna, 'Seife');
  await basement.setOffline(false);
  for (const phone of [anna, ben]) {
    await expect(phone.getByRole('checkbox')).toHaveCount(2, soon);
    await expect(box(phone, 'Kerzen')).not.toBeChecked();
    await expect(box(phone, 'Seife')).toBeVisible();
  }

  // Sharing ends on one phone while changes are waiting on the other phone of the same person.
  await basement.setOffline(true);
  await look(ben);
  await box(ben, 'Seife').click();
  await ben.getByLabel('Eigener Eintrag').fill('Pralinen');
  await ben.getByRole('button', { name: 'Dazu', exact: true }).click();
  const second = await (await browser.newContext({ baseURL: baseURL!, viewport: anna.viewportSize(), storageState: await basement.storageState() })).newPage();
  expect((await second.request.post('/api/shopping/leave', { headers: { Origin: baseURL! } })).status()).toBe(200);
  await basement.setOffline(false);
  await expect(ben.getByRole('link', { name: 'Gemeinsam einkaufen' })).toBeVisible(soon);
  await expect(box(ben, 'Pralinen')).toBeVisible();
  await expect(box(ben, 'Seife')).toBeChecked();
  await expect(anna.getByRole('link', { name: 'Gemeinsam einkaufen' })).toBeVisible(soon);
  await expect(box(anna, 'Pralinen')).toHaveCount(0);
  await expect(box(anna, 'Seife')).not.toBeChecked();
  for (const phone of [ben, second]) await phone.context().close();
});

test('the phone only asks while it is looked at, only on shared lists, and mostly gets an empty answer', async ({ page: anna, browser, baseURL }, { project }) => {
  test.skip(project.name !== 'hochkant', 'Takes half a minute and looks the same everywhere.');
  test.setTimeout(60_000);
  await becomeNewPerson(anna);
  const answers: number[] = [];
  anna.on('response', (response) => {
    if (/\/api\/shopping(\?|$)/.test(response.url())) answers.push(response.status());
  });
  await anna.goto('/einkauf');
  await expect(anna.getByText('Noch steht nichts drauf')).toBeVisible();
  await anna.waitForLoadState('networkidle');
  answers.length = 0;
  await anna.waitForTimeout(5500);
  expect(answers).toEqual([]);

  const { phone: ben, name: benName } = await secondPerson(browser, anna, baseURL!);
  await share(anna, ben, benName, baseURL!);
  await anna.reload();
  await expect(anna.getByRole('link', { name: `Gemeinsam mit ${benName}` })).toBeVisible();
  await anna.waitForLoadState('networkidle');
  answers.length = 0;
  await anna.waitForTimeout(11_000);
  expect(answers).toEqual([204, 204]);
  await anna.evaluate(() => Object.defineProperty(document, 'hidden', { value: true, configurable: true }));
  await anna.waitForTimeout(5500);
  expect(answers).toHaveLength(2);
  await anna.evaluate(() => Object.defineProperty(document, 'hidden', { value: false, configurable: true }));
  await anna.getByRole('navigation').getByRole('link', { name: 'Gemerkt' }).click();
  await anna.waitForTimeout(5500);
  expect(answers.length).toBeLessThanOrEqual(3);
  await ben.context().close();
});

test('nothing jumps and nothing moves under the finger while the other one is busy', async ({ page: anna, browser, baseURL }) => {
  const names = Array.from({ length: 30 }, (_, index) => `Ding ${String(index + 1).padStart(2, '0')}`);
  const { ben } = await inTheShop(anna, browser, baseURL!, names);
  const top = async (name: string) => (await box(anna, name).boundingBox())!.y;
  await box(anna, 'Ding 15').evaluate((element) => element.closest('li')!.scrollIntoView({ block: 'start' }));
  await anna.waitForTimeout(700);

  // Three lines above are done, a new one comes, and a recipe gets its card at the very top.
  const before = [await top('Ding 15'), await top('Ding 16')];
  await change(ben, baseURL!, tick('Ding 01'), tick('Ding 02'), tick('Ding 03'), entry('Äpfel'));
  const soup = await saveRecipe(ben, baseURL!, 'Mondsuppe', ['Kartoffeln', 'Lauch']);
  await ben.request.put(`/api/shopping/recipes/${soup}`, { headers: { Origin: baseURL! }, data: { portions: 4 } });
  await expect(box(anna, 'Ding 02')).toBeChecked(soon);
  await expect(anna.getByText('Mondsuppe')).toHaveCount(1, soon);
  const after = [await top('Ding 15'), await top('Ding 16')];
  after.forEach((y, index) => expect(Math.abs(y - before[index]!)).toBeLessThanOrEqual(1));

  // A finger rests on a line. What the other one does waits until it has gone.
  // Across, the lines do not begin at the edge.
  const x = anna.viewportSize()!.width / 2;
  const finger = await anna.context().newCDPSession(anna);
  const touch = (type: 'touchStart' | 'touchEnd', y = 0) => finger.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchStart' ? [{ x, y }] : [] });
  const held = await top('Ding 16');
  await touch('touchStart', held + 20);
  const news = anna.waitForResponse((response) => /\/api\/shopping\?/.test(response.url()) && response.status() === 200);
  await change(ben, baseURL!, tick('Ding 15'));
  await news;
  await anna.waitForTimeout(300);
  await expect(box(anna, 'Ding 15')).not.toBeChecked();
  expect(Math.abs((await top('Ding 16')) - held)).toBeLessThanOrEqual(1);
  await touch('touchEnd');
  await expect(box(anna, 'Ding 15')).toBeChecked({ timeout: 2000 });
  // Lifting the finger was a tap, and it was for the line it had been on.
  await expect(box(anna, 'Ding 16')).toBeChecked();

  // A line in the middle of the screen goes. A tap that was on its way to the next one does nothing.
  await anna.waitForTimeout(1200);
  const target = (await top('Ding 18')) + 20;
  await anna.evaluate(() => {
    const line = [...document.querySelectorAll('li')].find((element) => element.textContent === 'Ding 18')!;
    const y = line.getBoundingClientRect().top;
    const watch = window as unknown as { moved: Promise<void> };
    watch.moved = new Promise((resolve) => {
      const look = () => (Math.abs(line.getBoundingClientRect().top - y) > 5 || !line.isConnected ? resolve() : void requestAnimationFrame(look));
      look();
    });
  });
  await change(ben, baseURL!, tick('Ding 17'));
  await anna.evaluate(() => (window as unknown as { moved: Promise<void> }).moved);
  const count = await done(anna).count();
  await anna.touchscreen.tap(x, target);
  await anna.waitForTimeout(700);
  await expect(done(anna)).toHaveCount(count);
  // Now it is meant.
  await anna.touchscreen.tap(x, target);
  await expect(done(anna)).toHaveCount(count + 1);
  await expectUsable(anna);
  await ben.context().close();
});
