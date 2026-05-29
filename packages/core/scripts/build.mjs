import { build } from 'esbuild';

await build({
  entryPoints: ['src/index.ts'],
  bundle: true,
  format: 'esm',
  target: 'es2022',
  outfile: 'dist/index.js',
  minify: true,
  sourcemap: true,
  treeShaking: true,
});

// Separate JSX runtime entry — consumed via tsconfig's
// `jsxImportSource: "@flint/core"`. Built as a separate bundle so
// template-only projects don't ship JSX runtime code.
await build({
  entryPoints: ['src/jsx-runtime.ts'],
  bundle: true,
  format: 'esm',
  target: 'es2022',
  outfile: 'dist/jsx-runtime.js',
  minify: true,
  sourcemap: true,
  treeShaking: true,
});

console.log('Built dist/index.js + dist/jsx-runtime.js');
