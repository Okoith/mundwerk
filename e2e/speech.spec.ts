import { expect, test } from '@playwright/test';
import { expectUsable } from './helpers.ts';

test('admins see the state and what keeps ElevenLabs from being chosen', async ({ page }) => {
  await page.goto('/verwaltung');
  await page.getByRole('link', { name: 'Spracherkennung' }).click();
  await expect(page.getByLabel('Whisper', { exact: false }).first()).toBeChecked();
  await expect(page.getByText('bereit, schläft gerade')).toBeVisible();
  await expect(page.getByText('Der Schlüssel fehlt.', { exact: false })).toBeVisible();
  await expect(page.getByRole('radio', { name: /ElevenLabs/ })).toBeDisabled();
  await expectUsable(page);
});

test('switching to ElevenLabs asks first', async ({ page }) => {
  const settings = { service: 'whisper', useWordList: true, whisper: 'unreachable', elevenLabsProblem: null };
  const changes: unknown[] = [];
  await page.route('**/api/admin/speech', (route) => {
    if (route.request().method() === 'PATCH') {
      changes.push(route.request().postDataJSON());
      Object.assign(settings, route.request().postDataJSON());
    }
    return route.fulfill({ json: settings });
  });
  await page.goto('/verwaltung/spracherkennung');
  await expect(page.getByText('nicht erreichbar', { exact: true })).toBeVisible();
  const eleven = page.getByRole('radio', { name: /ElevenLabs/ });
  await eleven.click();
  await expect(page.getByRole('alertdialog')).toContainText('verlassen dann den Server');
  await expectUsable(page);
  await page.getByRole('button', { name: 'Bei Whisper bleiben' }).click();
  await expect(eleven).not.toBeChecked();
  expect(changes).toEqual([]);
  await eleven.click();
  await page.getByRole('button', { name: 'Zu ElevenLabs wechseln' }).click();
  await expect(eleven).toBeChecked();
  await page.getByRole('checkbox', { name: /Kurzliste/ }).click();
  await expect(page.getByRole('checkbox', { name: /Kurzliste/ })).not.toBeChecked();
  expect(changes).toEqual([{ service: 'elevenlabs' }, { useWordList: false }]);
});
