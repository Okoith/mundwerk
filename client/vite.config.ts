import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // The new version waits until the app has been closed. Reloading on its own
      // could throw away what someone is typing.
      registerType: 'prompt',
      // A separate file, because the CSP forbids inline scripts.
      injectRegister: 'script-defer',
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/^\/api\//, /^\/media\//],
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
    proxy: { '/api': 'http://127.0.0.1:3001' },
  },
});
