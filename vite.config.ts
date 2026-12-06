import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: {
    port: 5173,
    strictPort: false,
  },
  build: {
    outDir: 'dist-web',
    target: 'es2020',
    assetsInlineLimit: 8192,
  },
});
