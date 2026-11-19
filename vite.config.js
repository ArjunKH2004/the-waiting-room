
import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// Each build gets an id. It is baked into the page and also written to version.json, so an
// open page can notice a new deploy and reload itself (client/src/updater.js).
const BUILD_ID = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14) + Math.random().toString(36).slice(2, 6);
const versionFile = () => ({
  name: 'version-file',
  generateBundle() { this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build: BUILD_ID }) }); },
});

export default defineConfig({
  root: 'client',
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
  plugins: [versionFile()],
  base: './',
  publicDir: 'public',

  server: {
    port: 5173,
    fs: { allow: ['..'] },
    proxy: {
      '/api': 'http://localhost:8787',
      '/ws': { target: 'ws://localhost:8787', ws: true },
    },
  },

  build: {
    outDir: '../client/dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      input: {
        main: resolve('client/index.html'),
        admin: resolve('client/admin.html'),
      },
    },
  },
});
