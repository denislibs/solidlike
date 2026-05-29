import { defineConfig } from 'vite';
import { flint } from '@flint/vite';

export default defineConfig({
  plugins: [flint()],
  server: { port: 5190 },
});
