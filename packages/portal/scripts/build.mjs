import { build } from 'esbuild';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';

const here = dirname(fileURLToPath(import.meta.url));
const root = dirname(here);

await build({
  entryPoints: [resolve(root, 'src/index.ts')],
  outfile: resolve(root, 'dist/index.js'),
  format: 'esm',
  bundle: true,
  target: 'es2022',
  external: ['@flint/core', '@flint/template'],
  sourcemap: true,
  logLevel: 'info',
});

console.log('Built dist/index.js');
