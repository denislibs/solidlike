import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { flint } from '@flint/vite';

export default defineConfig({
  plugins: [flint({ typecheck: false })],
  resolve: {
    alias: {
      '~': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: { port: 5191 },
});
