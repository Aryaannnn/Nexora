import { availableParallelism } from 'node:os';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // Your own devices, through "tailscale serve". The port itself stays on 127.0.0.1.
    allowedHosts: ['.ts.net'],
    // The browser sees one address, and Vite passes /api calls to Node.js. That
    // matches production, so login cookies will work without CORS exceptions.
    proxy: { '/api': process.env.API_PROXY_TARGET ?? 'http://localhost:4000' },
  },
  test: {
    environment: 'jsdom',
    setupFiles: './src/test-setup.ts',
    // Each file builds a browser page of its own. With one file for every processor
    // core, they slow each other down so much that a test can run out of time.
    maxWorkers: Math.max(1, Math.min(4, availableParallelism() - 1)),
  },
});
