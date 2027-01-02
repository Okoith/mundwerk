import { type BrowserContext, type Page, devices, expect, test } from '@playwright/test';
import { createECDH, randomBytes, randomUUID } from 'node:crypto';
import { admin, fakePort } from '../playwright.config.ts';
import { becomeNewPerson, expectUsable } from './helpers.ts';

/*
 * The browser of the tests has no push service behind it. It gets an invented address, and
 * the server sends everything to fake-services.ts. What is real: the pages, the requests
 * and the service worker that shows a message.
 */
async function preparePhone(context: BrowserContext, { permission = 'granted' as NotificationPermission } = {}) {
  const curve = createECDH('prime256v1');
  const endpoint = `https://fcm.googleapis.com/wp/${randomUUID()}`;
  const keys = { p256dh: curve.generateKeys('base64url'), auth: randomBytes(16).toString('base64url') };
  await context.addInitScript(
    ({ endpoint, keys, permission }) => {
      let state = localStorage.getItem('test-permission') ?? 'default';
      Object.defineProperty(Notification, 'permission', { get: () => state });
      Notification.requestPermission = () => {
        localStorage.setItem('test-asked', String(Number(localStorage.getItem('test-asked') ?? 0) + 1));
        localStorage.setItem('test-permission', permission);
        state = permission;
        return Promise.resolve(permission);
      };
      const isOn = () => localStorage.getItem('test-subscribed') !== null;
      const subscription = { options: {}, toJSON: () => ({ endpoint, keys }), unsubscribe: () => (localStorage.removeItem('test-subscribed'), Promise.resolve(true)) };
      PushManager.prototype.getSubscription = () => Promise.resolve(isOn() ? (subscription as unknown as PushSubscription) : null);
      PushManager.prototype.subscribe = () => (localStorage.setItem('test-subscribed', 'yes'), Promise.resolve(subscription as unknown as PushSubscription));
    },
    { endpoint, keys, permission },
  );
  return async () => {
    const all = (await (await fetch(`http://127.0.0.1:${fakePort}/push`)).json()) as { endpoint: string; message: { title: string; body: string; path: string } }[];
    return all.filter((entry) => entry.endpoint === endpoint).map(({ message }) => message);
  };
}

const timers = (page: Page) => page.getByRole('checkbox', { name: /^Timer abgelaufen/ });
const recipes = (page: Page) => page.getByRole('checkbox', { name: /^Neues Rezept in der Familie/ });
const shopping = (page: Page) => page.getByRole('checkbox', { name: /^Gemeinsame Einkaufsliste/ });
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name });

async function addRecipe(page: Page, text = 'Die Nudeln 1 Minute kochen.') {
  const id = randomUUID();
  const recipe = { title: 'Mondnudeln', description: '', minutes: null, basePortions: 2, tags: [], coverImageId: null, ingredients: [], steps: ['Wasser aufsetzen.', text].map((step) => ({ text: step, imageId: null, ingredients: [] })) };
  const { status } = await page.evaluate(
    async ([id, body]) => fetch(`/api/recipes/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: body! }).then(({ status }) => ({ status })),
    [id, JSON.stringify({ baseVersion: null, recipe })],
  );
  expect(status).toBe(200);
  return id;
}

/** As if another app came to the front. Playwright cannot do that. */
const hide = (page: Page, isHidden: boolean) =>
  page.evaluate((hidden) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
    document.dispatchEvent(new Event('visibilitychange'));
  }, isHidden);

test('three switches that are off at first, and a trial', async ({ page, context }) => {
  const received = await preparePhone(context);
  await becomeNewPerson(page);
  await page.goto('/konto');
  await page.getByRole('link', { name: /^Mitteilungen/ }).click();
  await expect(timers(page)).not.toBeChecked();
  await expect(recipes(page)).not.toBeChecked();
  await expect(shopping(page)).not.toBeChecked();
  await expect(button(page, 'Probe schicken')).toBeHidden();
  // Nobody was asked before the first tap.
  expect(await page.evaluate(() => localStorage.getItem('test-asked'))).toBeNull();
  await timers(page).click();
  await expect(timers(page)).toBeChecked();
  expect(await page.evaluate(() => localStorage.getItem('test-asked'))).toBe('1');
  await button(page, 'Probe schicken').click();
  await expect(page.getByText('Die Probe ist unterwegs. Sie sollte gleich erscheinen.')).toBeVisible();
  await expectUsable(page);
  expect((await received()).map(({ title }) => title)).toEqual(['Mundwerk']);

  await shopping(page).click();
  await expect(shopping(page)).toBeChecked();
  await expect(recipes(page)).not.toBeChecked();
  await shopping(page).click();
  await expect(shopping(page)).not.toBeChecked();

  await page.reload();
  await expect(timers(page)).toBeChecked();
  await expect(shopping(page)).not.toBeChecked();
  await timers(page).click();
  await expect(button(page, 'Probe schicken')).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('test-subscribed'))).toBeNull();
});

test('whoever refuses learns where to switch it on again', async ({ page, context }) => {
  await preparePhone(context, { permission: 'denied' });
  await becomeNewPerson(page);
  await page.goto('/konto/mitteilungen');
  await recipes(page).click();
  await expect(page.getByText('Mitteilungen sind für Mundwerk ausgeschaltet.')).toBeVisible();
  await expect(recipes(page)).toBeDisabled();
  await expect(recipes(page)).not.toBeChecked();
  await expectUsable(page);
});

test('in the browser of an iPhone the way leads to the home screen first', async ({ browser, page, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: page.viewportSize(), storageState: admin.state, userAgent: devices['iPhone 15'].userAgent });
  const phone = await context.newPage();
  await phone.goto('/konto');
  await phone.getByRole('link', { name: /^Mitteilungen/ }).click();
  await expect(phone).toHaveURL('/konto/installieren');
  await phone.goto('/konto/mitteilungen');
  await expect(phone.getByRole('checkbox')).toHaveCount(0);
  await expect(phone.getByRole('link', { name: 'So geht es' })).toBeVisible();
  await expectUsable(phone);
  await context.close();
});

test('the first timer offers it, and what is seen is not reported', async ({ page, context }) => {
  const received = await preparePhone(context);
  await becomeNewPerson(page);
  await page.clock.install();
  const reports: { timers: { title: string; step: number; text: string; left: number }[] }[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/api/push/timers')) reports.push(request.postDataJSON());
  });
  const last = () => reports.at(-1)?.timers;
  const id = await addRecipe(page);
  await page.goto(`/rezepte/${id}/kochen`);
  await button(page, 'Weiter').click();
  await button(page, 'Timer 1 Min.').click();
  await expectUsable(page);
  await button(page, 'Mitteilungen einschalten').click();
  await expect(button(page, 'Mitteilungen einschalten')).toBeHidden();
  await expect.poll(last).toMatchObject([{ title: 'Mondnudeln', step: 1, text: '1 Minute' }]);

  // Paused, resumed and longer.
  await button(page, /^Timer 1 Minute/).click();
  await button(page, 'Pause').click();
  await expect.poll(last).toEqual([]);
  await button(page, 'Weiterlaufen lassen').click();
  await expect.poll(() => last()?.length).toBe(1);
  await button(page, '+ 1 Minute').click();
  await expect.poll(() => last()?.[0]?.left).toBeGreaterThan(61_000);
  await button(page, 'Schließen').click();

  // Taken back shortly before the end. Then it rings here and nowhere else.
  await page.clock.runFor(100_000);
  expect(last()).toHaveLength(1);
  await page.clock.runFor(15_000);
  await expect.poll(last).toEqual([]);
  // Covered at the last moment: there again. Back in time: taken back again.
  await hide(page, true);
  await expect.poll(() => last()?.length).toBe(1);
  await hide(page, false);
  await expect.poll(last).toEqual([]);
  await page.clock.runFor(10_000);
  await expect(page.getByRole('alertdialog', { name: 'Zeit ist um' })).toBeVisible();
  const before = reports.length;
  await hide(page, true);
  await page.clock.runFor(1000);
  expect(reports).toHaveLength(before);
  expect(await received()).toEqual([]);
});

test('a hidden phone gets the message from the server, and it leads to the step', async ({ page, context }) => {
  const received = await preparePhone(context);
  await becomeNewPerson(page);
  await page.goto('/konto/mitteilungen');
  await timers(page).click();
  await expect(timers(page)).toBeChecked();
  const id = await addRecipe(page, 'Kurz 2 Sekunden warten.');
  await page.goto(`/rezepte/${id}/kochen?schritt=2`);
  await expect(page.getByText('Schritt 2 von 2')).toBeVisible();
  // Only for the way in.
  await expect(page).toHaveURL(`/rezepte/${id}/kochen`);
  await button(page, 'Timer 2 Sek.').click();
  await hide(page, true);
  await expect.poll(received, { timeout: 10_000 }).toHaveLength(1);
  expect((await received())[0]).toMatchObject({ title: 'Mondnudeln', body: 'Schritt 2: Die Zeit ist um (2 Sekunden).', path: `/rezepte/${id}/kochen?schritt=2` });
  await page.waitForTimeout(1500);
  expect(await received()).toHaveLength(1);
});

test('the service worker shows every message, even a broken one, and opens the right page', async ({ page, context }, { project }) => {
  test.skip(project.name !== 'hochkant', 'does not depend on the size');
  await context.grantPermissions(['notifications']);
  await page.goto('/');
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  const devtools = await context.newCDPSession(page);
  const registered = new Promise<string>((resolve) => {
    devtools.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => registrations[0] && resolve(registrations[0].registrationId));
  });
  await devtools.send('ServiceWorker.enable');
  const registrationId = await registered;
  const origin = new URL(page.url()).origin;
  const deliver = (data: string) => devtools.send('ServiceWorker.deliverPushMessage', { origin, registrationId, data });
  const [worker] = context.serviceWorkers();
  // The browser on GitHub has no place to keep notifications. What the worker wants to show
  // is noted instead.
  await worker!.evaluate(() => {
    const scope = globalThis as unknown as { shown: object[]; registration: ServiceWorkerRegistration };
    scope.shown = [];
    scope.registration.showNotification = (title, options) => {
      const { body, tag, data } = options!;
      scope.shown.push({ title, body, tag, path: (data as { path: string }).path });
      return Promise.resolve();
    };
  });
  const shown = () => worker!.evaluate(() => (globalThis as unknown as { shown: object[] }).shown);
  const message = { title: 'Mondnudeln', body: 'Schritt 2', path: '/konto', tag: 'timer-1' };
  await deliver(JSON.stringify(message));
  await expect.poll(shown).toEqual([message]);
  for (const broken of ['kaputt', 'null', '{}']) await deliver(broken);
  const general = { title: 'Mundwerk', body: 'Öffne Mundwerk, es gibt etwas Neues.', path: '/', tag: '' };
  await expect.poll(shown).toEqual([message, general, general, general]);

  // An open app goes there without loading anew.
  await page.evaluate(() => Object.assign(window, { stillHere: true }));
  await worker!.evaluate(() => {
    // Focus needs a real tap, which no test can give. Everything else is as it will be.
    const { WindowClient } = globalThis as unknown as { WindowClient: { prototype: object } };
    Object.defineProperty(WindowClient.prototype, 'focus', { value(this: unknown) { return Promise.resolve(this); } });
    dispatchEvent(Object.assign(new Event('notificationclick'), { notification: { close() {}, data: { path: '/konto' } }, waitUntil() {} }));
  });
  await expect(page).toHaveURL('/konto');
  expect(await page.evaluate(() => (window as { stillHere?: boolean }).stillHere)).toBe(true);
});
