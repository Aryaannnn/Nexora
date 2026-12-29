import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { RULES } from './browser-rules';

const page = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** Only in the finished pages. While developing, Vite needs a connection of its own. */
const strictBrowser: Plugin = {
  name: 'strict-browser',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      attrs: { 'http-equiv': 'Content-Security-Policy', content: RULES },
      injectTo: 'head-prepend',
    },
  ],
};

export default defineConfig({
  // The address on GitHub Pages is https://aryaannnn.github.io/Nexora/
  base: '/Nexora/',
  appType: 'mpa', // Several pages. An unknown address is a 404, as on GitHub.
  plugins: [react(), tailwindcss(), strictBrowser],
  server: { port: 5180, strictPort: true },
  preview: { port: 5180, strictPort: true },
  build: {
    modulePreload: { polyfill: false }, // It would use fetch, which is not allowed.
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 900, // The demo is the whole app. The first page is small.
    rolldownOptions: {
      input: [page('index.html'), page('demo/index.html'), page('404.html')],
    },
  },
  test: { environment: 'jsdom', setupFiles: '../web/src/test-setup.ts' },
});
