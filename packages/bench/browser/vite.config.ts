import { defineConfig } from 'vite';
import solid from 'vite-plugin-solid';

export default defineConfig({
  root: __dirname,
  server: { port: 5300, strictPort: false },
  optimizeDeps: { exclude: ['@flint/core'] },
  // Solid needs its babel-plugin-jsx-dom-expressions; we scope it to the
  // .tsx file in this directory so Flint's tsx files (in examples/) aren't
  // accidentally double-compiled.
  plugins: [solid({ include: /browser\/solid-runner\.tsx$/ })],
});
