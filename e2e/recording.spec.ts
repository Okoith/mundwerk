import { type Page, expect, test } from '@playwright/test';
import { becomeNewPerson, expectUsable } from './helpers.ts';

const record = (page: Page) => page.getByRole('button', { name: 'Antippen und loslegen' });
const finish = (page: Page) => page.getByRole('button', { name: 'Fertig erzählt' });
const send = (page: Page) => page.getByRole('button', { name: 'Rezept aufschreiben lassen' });
const title = (page: Page) => page.getByRole('heading', { level: 1 });

/** Everyone has their own drafts, so every test takes an account of its own. */
test.beforeEach(({ page }) => becomeNewPerson(page));

async function recordFor(page: Page, seconds: string) {
  await page.goto('/neu');
  await record(page).click();
  await expect(page.getByRole('timer')).toHaveText(seconds, { timeout: 15_000 });
}

test('from telling to the saved recipe', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Neu', exact: true }).click();
  await expect(title(page)).toHaveText('Erzähl mir dein Rezept');
  await expectUsable(page);
  await record(page).click();
  await expect(title(page)).toHaveText('Ich höre zu …');
  await expect(page.getByRole('timer')).toHaveText('0:01');
  await expectUsable(page);

  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(title(page)).toHaveText('Kurze Pause');
  const paused = await page.getByRole('timer').textContent();
  await page.waitForTimeout(1200);
  await expect(page.getByRole('timer')).toHaveText(paused!);
  await page.getByRole('button', { name: 'Weitererzählen' }).click();
  await expect(page.getByRole('timer')).not.toHaveText(paused!);

  await finish(page).click();
  await expect(title(page)).toHaveText('Fertig erzählt');
  await expectUsable(page);
  await page.getByRole('button', { name: 'Anhören' }).click();
  await expect(page.getByRole('button', { name: 'Anhalten' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Anhören' })).toBeVisible({ timeout: 10_000 });

  await send(page).click();
  await expect(title(page)).toHaveText('Dein Rezept wird aufgeschrieben');
  await expect(title(page)).toHaveText('Passt das so?', { timeout: 20_000 });
  await expectUsable(page);
  await expect(page.getByLabel('Gericht', { exact: true })).toHaveValue('Mondeier');
  // Word for word above what became of it, and what the step needs below.
  const step = page.getByRole('listitem').filter({ has: page.getByLabel('Schritt 2', { exact: true }) });
  await expect(step).toContainText('„Dann streust du Cheyenne-Pfeffer und Schnittlauch drüber.“');
  await expect(step).toContainText('Dafür: Cayennepfeffer, Schnittlauch');

  const questions = page.getByRole('region', { name: 'Rückfragen' }).getByRole('group');
  await expect(questions).toHaveCount(3);
  await expect(questions.nth(1)).toContainText('Cayennepfeffer und Schnittlauch');
  await questions.nth(1).getByRole('button', { name: 'Ja, ergänzen' }).click();
  await expect(page.getByLabel('Menge der Zutat 2')).toBeFocused();
  await questions.filter({ hasText: 'Meintest du' }).getByRole('button', { name: 'Nein, „Cheyenne-Pfeffer“' }).click();
  await expect(page.getByLabel('Zutat 2', { exact: true })).toHaveValue('Cheyenne-Pfeffer');
  await expect(page.getByLabel('Schritt 2', { exact: true })).toHaveValue('Cheyenne-Pfeffer und Schnittlauch darüberstreuen.');

  // Looking at it later loses nothing, and answers are not asked for again.
  await page.getByLabel('Beschreibung').fill('Vom Mond.');
  await page.getByRole('link', { name: 'Später prüfen' }).click();
  const drafts = page.getByRole('region', { name: 'Offene Entwürfe' });
  await expect(drafts).toContainText('bereit zum Prüfen');
  await expectUsable(page);
  await drafts.getByRole('link').click();
  await expect(page.getByLabel('Beschreibung')).toHaveValue('Vom Mond.');
  await expect(questions).toHaveCount(1);
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(title(page)).toHaveText('Mondeier');
  await expect(page.getByRole('list', { name: 'Zutaten und Zeiten zu Schritt 1' })).toHaveText('4 Eier');
  await page.goto('/');
  await expect(page.getByRole('link', { name: /Mondeier/ }).first()).toBeVisible();
  await expect(drafts).toHaveCount(0);
});

test('an app that dies while recording keeps what was said', async ({ page }) => {
  await recordFor(page, '0:04');
  // Without a chance to tidy up.
  const address = page.url();
  await page.goto('about:blank');
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Offene Entwürfe' })).toContainText('noch nicht abgeschickt');
  await page.goto(address);
  await expect(page.getByText('Deine Aufnahme ist noch da.')).toBeVisible();
  await page.getByRole('button', { name: 'Anhören' }).click();
  await expect(page.getByRole('button', { name: 'Anhalten' })).toBeVisible();
  await send(page).click();
  await expect(title(page)).toHaveText('Passt das so?', { timeout: 20_000 });
  await page.goto('/neu');
  await expect(record(page)).toBeVisible();
});

test('without a connection the recording stays on the phone', async ({ page }) => {
  await recordFor(page, '0:01');
  await finish(page).click();
  await page.route('**/api/drafts/*', (route) => route.abort());
  await send(page).click();
  await expect(page.getByRole('alert')).toContainText('Deine Aufnahme bleibt auf dem Handy.');
  await expectUsable(page);
  await page.reload();
  await page.unroute('**/api/drafts/*');
  await send(page).click();
  await expect(title(page)).toHaveText('Passt das so?', { timeout: 20_000 });
});

test('an answer that gets lost does not lead to a second draft', async ({ page }) => {
  await recordFor(page, '0:01');
  await finish(page).click();
  let sent = 0;
  await page.route('**/api/drafts/*', async (route) => {
    if (route.request().method() !== 'POST' || (sent += 1) > 1) return route.continue();
    await route.fetch();
    return route.abort();
  });
  await send(page).click();
  await page.getByRole('button', { name: 'Noch einmal abschicken' }).click();
  await expect(title(page)).toHaveText('Passt das so?', { timeout: 20_000 });
  expect(sent).toBe(2);
  await page.getByRole('link', { name: 'Später prüfen' }).click();
  await expect(page.getByRole('region', { name: 'Offene Entwürfe' }).getByRole('listitem')).toHaveCount(1);
});

test('discarding asks first, before and after sending', async ({ page }) => {
  await recordFor(page, '0:01');
  await page.getByRole('button', { name: 'Schließen' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('Was soll mit deiner Aufnahme passieren?');
  await expectUsable(page);
  await page.getByRole('button', { name: 'Weitererzählen' }).click();
  await finish(page).click();
  await page.getByRole('button', { name: 'Verwerfen' }).click();
  await page.getByRole('button', { name: 'Behalten' }).click();
  await send(page).click();
  await expect(title(page)).toHaveText('Passt das so?', { timeout: 20_000 });
  await page.getByRole('button', { name: 'Neu erzählen' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Neu erzählen' }).click();
  await expect(record(page)).toBeVisible();
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Noch nicht fertig' })).toHaveCount(0);
});

test('someone else on the same phone does not see the recording', async ({ page }) => {
  await recordFor(page, '0:01');
  await finish(page).click();
  await expect(send(page)).toBeVisible();
  // As if the session had ended. The recording belongs to the account.
  const state = await page.evaluate(async () => (await (await fetch('/api/session')).json()) as object);
  await page.route('**/api/session', (route) => route.fulfill({ json: { ...state, id: 'jemand-anders' } }));
  await page.reload();
  await expect(record(page)).toBeVisible();
  await page.unroute('**/api/session');
  await page.reload();
  await expect(send(page)).toBeVisible();
});

test('without permission it explains the way and offers the editor', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', 'NotAllowedError'));
  });
  await page.goto('/neu');
  await record(page).click();
  await expect(title(page)).toHaveText('Ich kann dich nicht hören');
  await expect(page.getByRole('listitem').first()).toBeVisible();
  await expectUsable(page);
  await page.getByRole('link', { name: 'Lieber selbst schreiben' }).click();
  await expect(title(page)).toHaveText('Neues Rezept');
});

test('a call pauses the recording, and it goes on afterwards', async ({ page }) => {
  await page.addInitScript(() => {
    const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const stream = await open(constraints);
      Object.assign(window, { ring: () => stream.getAudioTracks()[0]!.dispatchEvent(new Event('mute')) });
      return stream;
    };
  });
  await recordFor(page, '0:01');
  await page.evaluate(() => (window as unknown as { ring(): void }).ring());
  await expect(title(page)).toHaveText('Kurze Pause');
  await expect(page.getByText('Etwas anderes hat das Mikrofon gebraucht')).toBeVisible();
  await page.getByRole('button', { name: 'Weitererzählen' }).click();
  await expect(title(page)).toHaveText('Ich höre zu …');
});

const draft = {
  id: 'd', kind: 'recording', photos: [], choices: [], status: 'transcribing', isWaiting: false, title: '', seconds: 102, createdAt: '2026-12-31T10:00:00.000Z',
  error: null, transcript: null, progress: { share: 0.46, remainingSeconds: 27 }, result: null,
};

test('the progress says what it knows, and asks only while someone is looking', async ({ page }) => {
  let now: object = draft;
  let asked = 0;
  await page.route('**/api/drafts/d', (route) => ((asked += 1), route.fulfill({ json: now })));
  await page.goto('/entwurf/d');
  await expect(page.getByText('1:42 Minuten')).toBeVisible();
  await expect(page.getByText('noch etwa 30 Sekunden')).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Zuhören' })).toHaveAttribute('aria-valuenow', '46');
  await expectUsable(page);

  now = { ...draft, isWaiting: true, status: 'uploaded', progress: null };
  await expect(page.getByText('Gleich bist du dran')).toBeVisible();
  await expect(page.getByRole('progressbar')).toHaveCount(0);

  now = { ...draft, status: 'structuring', progress: null, transcript: 'Vier Eier in die Pfanne.' };
  await expect(page.getByText('5 Wörter verstanden')).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Aufräumen' })).not.toHaveAttribute('aria-valuenow');

  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
  });
  await page.waitForTimeout(2200);
  const before = asked;
  await page.waitForTimeout(2500);
  expect(asked).toBe(before);
  now = { ...draft, status: 'failed', progress: null, error: 'Beim Zuhören ist die Spracherkennung ausgefallen.' };
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(title(page)).toHaveText('Das hat nicht geklappt');
  await expect(page.getByRole('alert').filter({ hasText: 'ausgefallen' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Mit dem gehörten Text weitermachen' })).toHaveCount(0);
  await expectUsable(page);
  await page.route('**/api/drafts/d/retry', (route) => route.fulfill({ json: (now = draft) }));
  await page.getByRole('button', { name: 'Noch einmal versuchen' }).click();
  await expect(page.getByText('noch etwa 30 Sekunden')).toBeVisible();
});
