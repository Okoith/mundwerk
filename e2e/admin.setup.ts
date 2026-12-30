import { execFileSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { admin, dataDir } from '../playwright.config.ts';

// Uses the real script and the real first login, like on the server. Running it again
// on an existing database gives the same admin a new start password.
test('first admin gets in', async ({ page }) => {
  const output = execFileSync(process.execPath, ['server/src/admin-cli.ts'], {
    input: `${admin.name}\n`,
    env: { ...process.env, DATA_DIR: dataDir },
    encoding: 'utf8',
  });
  const startPassword = /Startpasswort: (\S+)/.exec(output)![1]!;

  await page.goto('/');
  await page.getByLabel('Dein Name').fill(admin.name);
  await page.getByLabel('Passwort', { exact: true }).fill(startPassword);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await page.getByLabel('Neues Passwort', { exact: true }).fill(admin.password);
  await page.getByLabel('Neues Passwort wiederholen', { exact: true }).fill(admin.password);
  await page.getByRole('button', { name: 'Passwort speichern' }).click();
  await expect(page.getByRole('link', { name: 'Mein Konto' })).toBeVisible();
  await page.context().storageState({ path: admin.state });
});
