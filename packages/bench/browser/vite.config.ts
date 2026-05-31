import { defineConfig } from 'vite';

export default defineConfig({
  root: __dirname,
  server: { port: 5300, strictPort: false },
  optimizeDeps: { exclude: ['@flint/core'] },
});
