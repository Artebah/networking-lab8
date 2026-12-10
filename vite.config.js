import { defineConfig } from 'vite';

export default defineConfig({
  root: 'spa',
  build: { outDir: '../dist', emptyOutDir: true },
});
