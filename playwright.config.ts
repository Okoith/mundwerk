import { defineConfig } from '@playwright/test';

const port = 3101;

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'e2e/results',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    locale: 'de-DE',
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
  projects: [
    { name: 'hochkant', use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
    { name: 'klein', use: { viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true } },
    { name: 'quer', use: { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true } },
  ],
  // Tests the built app as Express delivers it, including the real headers.
  webServer: {
    command: 'npm run build && npm start',
    url: `http://127.0.0.1:${port}/api/health`,
    env: { PORT: String(port), DATA_DIR: 'e2e/results/data' },
  },
});
