import { defineConfig, type Plugin } from 'vite';
import solid from 'vite-plugin-solid';
import react from '@vitejs/plugin-react-swc';
import preact from '@preact/preset-vite';
import vue from '@vitejs/plugin-vue';
import { svelte } from '@sveltejs/vite-plugin-svelte';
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
    // Each framework's plugin is *included* only on its own runner file —
    // so the React plugin doesn't try to rewrite the Solid runner, the
    // Solid plugin doesn't see Preact, etc. Without these `include`
    // filters the plugins fight each other (each thinks every JSX file
    // is theirs).
    solid({ include: /browser\/(solid-runner|krausest-solid)\.tsx$/ }),
    react({ include: /browser\/krausest-react\.tsx$/ }),
    preact({
      include: /browser\/krausest-preact\.tsx$/,
      babel: { babelrc: false, configFile: false },
      // The default preset wires up @prefresh/vite, which double-injects
      // its refresh runtime when it co-exists with the React-SWC plugin
      // ("Identifier 'prevRefreshReg' has already been declared").
      // We're benchmarking, not iterating — turn it off.
      prefreshEnabled: false,
      reactAliasesEnabled: false,
    }),
    vue({ include: /browser\/krausest-vue-app\.vue$/ }),
    svelte({
      // Default plugin already filters to *.svelte. We just rely on that.
      compilerOptions: { runes: true },
    }),
    // Flint dom-runtime path is scoped to its runners so the other files
    // (keyed-runner.ts, solid-runner.tsx, krausest-*.tsx) are untouched.
    flintJsxScoped(/browser\/(flint-jsx-runner|krausest-flint)\.tsx$/),
  ],
});
