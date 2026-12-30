// Draws the app icons from the logo in the mockup. The results are committed, this
// only has to run again when the logo changes: npm run icons
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const target = path.resolve(import.meta.dirname, '../client/public');

interface IconOptions {
  /** Width of the logo as a share of the icon. */
  scale: number;
  radius?: number;
}

function icon({ scale, radius = 0 }: IconOptions): string {
  const size = 512;
  // The logo fills x 3 to 27 and y 2.5 to 27 of its 30 unit canvas.
  const factor = (size * scale) / 24;
  const x = size / 2 - 15 * factor;
  const y = size / 2 - 14.75 * factor;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}"><rect width="${size}" height="${size}" rx="${radius}" fill="#4F5A2E"/><g transform="translate(${x} ${y}) scale(${factor})"><path d="M3 13C3 6.5 8 2.5 15 2.500S27 6.5 27 13 22 23.5 15 23.500c-1.3 0-2.5-.1-3.7-.4L5 27l1.2-6.200C4.2 19 3 16.3 3 13Z" fill="#E0832F"/><path d="M8.5 12.500h13c0 4-2.7 6.5-6.5 6.500s-6.5-2.5-6.5-6.500Z" fill="#FFFBF3"/></g></svg>\n`;
}

const rounded = icon({ scale: 0.62, radius: 112 });
// iOS rounds the corners itself and turns transparency black, so this one is square.
const square = icon({ scale: 0.6 });
// Android may crop everything outside a circle of 80 percent.
const maskable = icon({ scale: 0.5 });

await fs.writeFile(path.join(target, 'favicon.svg'), rounded);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const page = await browser.newPage();
for (const [name, svg, size] of [
  ['icon-192.png', rounded, 192],
  ['icon-512.png', rounded, 512],
  ['icon-maskable-192.png', maskable, 192],
  ['icon-maskable-512.png', maskable, 512],
  ['apple-touch-icon.png', square, 180],
] as const) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:100vw}</style>${svg}`);
  await page.screenshot({ path: path.join(target, name), omitBackground: true });
}
await browser.close();
