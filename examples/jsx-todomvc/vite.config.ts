import { defineConfig } from 'vite';
import { flint } from '@flint/vite';

export default defineConfig({
  plugins: [flint({ typecheck: false, jsxMode: 'dom-runtime' })],
  server: { port: 5190 },
});
