import { build } from 'esbuild';

// Multi-entry build with code splitting so the JSX runtime and the main
// entry SHARE the same `component.ts` / `parts.ts` modules (and thus the
// same `_setJSXRenderer` / `_setJSXMaterializer` state). Without splitting,
// each entry would bundle its own copy, and JSX hooks registered by the
// jsx-runtime bundle would invisible to bootstrap() in the main bundle.
await build({
  entryPoints: ['src/index.ts', 'src/jsx-runtime.ts'],
  bundle: true,
  format: 'esm',
  target: 'es2022',
  outdir: 'dist',
  splitting: true,
  minify: true,
  sourcemap: true,
  treeShaking: true,
});

console.log('Built dist/index.js + dist/jsx-runtime.js (with shared chunk)');
