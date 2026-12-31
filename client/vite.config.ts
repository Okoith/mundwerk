import { readFileSync } from 'node:fs';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
const commit = /^[0-9a-f]{7,40}$/.exec(process.env.MUNDWERK_COMMIT ?? '')?.[0].slice(0, 7);

export default defineConfig({
  // Baked in, so the app shows what is really loaded and not what the server has.
  define: { __APP_VERSION__: JSON.stringify(commit ? `${version} (${commit})` : version) },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // The new version waits until the app has been closed. Reloading on its own
      // could throw away what someone is typing.
      registerType: 'prompt',
      // Registered in src/update.ts, which also handles updates.
      injectRegister: null,
      workbox: {
        // Shows the notifications, see client/public/push.js.
        importScripts: ['push.js'],
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: 'index.html',
        // Claude takes the page of the app at the last two for a login with OAuth.
        navigateFallbackDenylist: [/^\/api\//, /^\/media\//, /^\/mcp/i, /^\/\.well-known(\/|$)/i],
        cleanupOutdatedCaches: true,
      },
      manifest: {
        id: '/',
        name: 'Mundwerk',
        short_name: 'Mundwerk',
        description: 'Unsere Familienrezepte',
        lang: 'de',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        // No fixed orientation: cooking mode will need landscape.
        theme_color: '#4F5A2E',
        background_color: '#F4ECDD',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  build: {
    // Inlined images would be data: URLs, which the CSP blocks.
    assetsInlineLimit: 0,
  },
  server: {
    // The dev server would otherwise refuse files outside of client/.
    fs: { allow: ['..'] },
    proxy: Object.fromEntries(['/api', '/media', '/mcp', '/.well-known'].map((path) => [path, 'http://127.0.0.1:3001'])),
  },
});
