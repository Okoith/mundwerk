import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { test } from '@playwright/test';
import { versions } from '../playwright.config.ts';

test('build an old and a new version', async () => {
  // One after the other, Vite refuses to build the same project twice at once.
  for (const commit of [versions.old, versions.new]) {
    await promisify(execFile)(process.execPath, ['node_modules/vite/bin/vite.js', 'build', 'client', '--outDir', versions.dir(commit), '--emptyOutDir'], {
      env: { ...process.env, MUNDWERK_COMMIT: commit },
    });
  }
});
