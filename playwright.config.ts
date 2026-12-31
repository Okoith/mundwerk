import path from 'node:path';
import { defineConfig } from '@playwright/test';

const port = 3101;
export const fakePort = 3102;

export const admin = { name: 'Testchefin', password: 'testchefin-kocht', state: 'e2e/results/admin.json' };
export const dataDir = 'e2e/results/data';
/** Two builds of the app that differ only in their commit. */
export const versions = { old: 'aaaaaaa', new: 'bbbbbbb', dir: (commit: string) => path.resolve('e2e/results/version', commit) };
const phone = { hasTouch: true, isMobile: true, storageState: admin.state };

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'e2e/results',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    locale: 'de-DE',
    launchOptions: {
      executablePath: process.env.CHROMIUM_PATH,
      // A microphone that beeps, and nobody has to allow it.
      args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
    },
  },
  projects: [
    { name: 'admin', testMatch: 'admin.setup.ts' },
    { name: 'versionen', testMatch: 'versions.setup.ts' },
    { name: 'hochkant', dependencies: ['admin', 'versionen'], use: { ...phone, viewport: { width: 390, height: 844 } } },
    { name: 'klein', dependencies: ['admin', 'versionen'], use: { ...phone, viewport: { width: 320, height: 568 } } },
    { name: 'quer', dependencies: ['admin', 'versionen'], use: { ...phone, viewport: { width: 844, height: 390 } } },
  ],
  // Tests the built app as Express delivers it, including the real headers.
  webServer: [
    {
      command: 'node e2e/fake-services.ts',
      url: `http://127.0.0.1:${fakePort}/health`,
      env: { PORT: String(fakePort) },
    },
    {
      command: 'npm run build && npm start',
      url: `http://127.0.0.1:${port}/api/health`,
      env: {
        PORT: String(port),
        DATA_DIR: dataDir,
        PUBLIC_ORIGIN: `http://127.0.0.1:${port}`,
        WHISPER_URL: `http://127.0.0.1:${fakePort}`,
        // No test sends a real notification.
        PUSH_GATEWAY: `http://127.0.0.1:${fakePort}/push`,
        // Whatever is set on this computer must not cost anything here.
        ELEVENLABS_API_KEY: '',
        ANTHROPIC_API_KEY: 'not-a-real-key',
        ANTHROPIC_MODEL: 'claude-sonnet-5-6',
        ANTHROPIC_BASE_URL: `http://127.0.0.1:${fakePort}`,
      },
    },
  ],
});
