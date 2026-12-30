import { defineConfig } from '@playwright/test';

const port = 3101;

export const admin = { name: 'Testchefin', password: 'testchefin-kocht', state: 'e2e/results/admin.json' };
export const dataDir = 'e2e/results/data';
const phone = { hasTouch: true, isMobile: true, storageState: admin.state };

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'e2e/results',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    locale: 'de-DE',
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
  projects: [
    { name: 'admin', testMatch: 'admin.setup.ts' },
    { name: 'hochkant', dependencies: ['admin'], use: { ...phone, viewport: { width: 390, height: 844 } } },
    { name: 'klein', dependencies: ['admin'], use: { ...phone, viewport: { width: 320, height: 568 } } },
    { name: 'quer', dependencies: ['admin'], use: { ...phone, viewport: { width: 844, height: 390 } } },
  ],
  // Tests the built app as Express delivers it, including the real headers.
  webServer: {
    command: 'npm run build && npm start',
    url: `http://127.0.0.1:${port}/api/health`,
    env: { PORT: String(port), DATA_DIR: dataDir, PUBLIC_ORIGIN: `http://127.0.0.1:${port}` },
  },
});
