import { defineConfig, type Plugin } from 'vite';
import solid from 'vite-plugin-solid';
import { compile as compileFlintJsx } from '@flint/jsx-compiler';
import { transform as swcTransform } from '@swc/core';

/**
 * Scoped Flint dom-runtime compiler: applies the @flint/jsx-compiler
 * (then SWC for decorators / TS) only to flint-jsx-runner.tsx. Doing it
 * inline (instead of importing the full @flint/vite plugin) avoids
 * tugging on the codegen pipeline and accidentally compiling the
 * tagged-template runner or solid-runner.
 */
function flintJsxScoped(matcher: RegExp): Plugin {
  return {
    name: 'flint-jsx-scoped',
    enforce: 'pre',
    config() {
      // Tell esbuild to skip the matched file — we handle it ourselves
      // (compiler + SWC). The other .ts files still go through esbuild.
      return { esbuild: { exclude: matcher } };
    },
    async transform(code, id) {
      const filename = id.split('?', 1)[0]!;
      if (!matcher.test(filename)) return null;
      let source = code;
      let inputSourceMap: string | undefined;
      const pre = compileFlintJsx(source, { filename });
      if (pre.transformed) {
        source = pre.code;
        if (pre.map) inputSourceMap = pre.map;
      }
      const result = await swcTransform(source, {
        filename,
        sourceMaps: true,
        ...(inputSourceMap ? { inputSourceMap } : {}),
        isModule: true,
        jsc: {
          parser: { syntax: 'typescript', tsx: true, decorators: true },
          target: 'es2022',
          transform: {
            decoratorVersion: '2022-03',
            react: {
              runtime: 'automatic',
              importSource: '@flint/core',
              throwIfNamespace: false,
            },
          },
        },
      });
      return { code: result.code, map: result.map ?? null };
    },
  };
}

export default defineConfig({
  root: __dirname,
  server: { port: 5300, strictPort: false },
  optimizeDeps: { exclude: ['@flint/core', '@flint/dom-runtime'] },
  plugins: [
    // Solid's pipeline is scoped to its own runner.
    solid({ include: /browser\/solid-runner\.tsx$/ }),
    // Flint dom-runtime path is scoped to its runner so the other files
    // (keyed-runner.ts, solid-runner.tsx) are untouched.
    flintJsxScoped(/browser\/flint-jsx-runner\.tsx$/),
  ],
});
