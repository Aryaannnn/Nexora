import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // The browser sees one address, and Vite passes /api calls to Node.js. That
    // matches production, so login cookies will work without CORS exceptions.
    proxy: { '/api': process.env.API_PROXY_TARGET ?? 'http://localhost:4000' },
  },
  test: { environment: 'jsdom', setupFiles: './src/test-setup.ts' },
});
