import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // The build is one HTML file, so the design can be shown to anyone without a server.
  plugins: [react(), tailwindcss(), viteSingleFile()],
  // The real app uses 5173, so both can run side by side.
  server: { port: 5174, host: '127.0.0.1' },
  test: { environment: 'jsdom' },
});
