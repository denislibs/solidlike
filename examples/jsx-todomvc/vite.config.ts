import { defineConfig } from 'vite';
import { flint } from '@flint/vite';

export default defineConfig({
  plugins: [flint({ typecheck: true })],
  server: { port: 5190 },
});
