import { transform as swcTransform } from '@swc/core';
import { precompileJsxToTemplate } from './jsx-template-precompile.js';
import { compile as compileDomRuntime } from '@flint/jsx-compiler';

/**
 * Transform a TypeScript / TSX source through SWC.
 *
 * Why SWC and not Vite's built-in esbuild? esbuild only implements the legacy
 * `experimentalDecorators` TC39 stage-1 spec, not the Stage-3 native decorators
 * Flint targets (TS 5.0+). A `@Component(...)` decorator passes through
 * esbuild as a syntax error in the browser. SWC supports the 2022-03 spec
 * and the only mature transformer that does.
 *
 * Two JSX modes:
 *   - 'template' (default): folds JSX subtrees into `_$html` tagged-template
 *     literals → @flint/template runtime path. No package additions, full
 *     backwards compat.
 *   - 'dom-runtime': compiles JSX into specialised imperative DOM code calling
 *     @flint/dom-runtime helpers (`_$template`, `_$insert`, `_$className`, ...).
 *     Solid-grade fast path; requires the @flint/dom-runtime package at
 *     runtime.
 *
 * SWC always runs as the final stage to handle Stage-3 decorators + TS.
 */
export type JsxMode = 'template' | 'dom-runtime';

export interface SwcOpts {
  /** Source code as a string. */
  source: string;
  /** File path (used for source maps + extension-based config). */
  filename: string;
  /** Production mode — minify + drop dev-only JSX info. */
  isProd: boolean;
  /** Disable the JSX→template precompile pass. */
  jsxTemplatePrecompile?: boolean;
  /** JSX compilation target. Default: 'template'. */
  jsxMode?: JsxMode;
}

export interface SwcOut {
  code: string;
  map: string | undefined;
}

export async function transformWithSwc(opts: SwcOpts): Promise<SwcOut> {
  const isTsx = opts.filename.endsWith('.tsx');
  let source = opts.source;
  const mode: JsxMode = opts.jsxMode ?? 'template';

  // Source map produced by the pre-pass (only dom-runtime mode currently
  // emits one). Threaded into SWC via `inputSourceMap` so the final map
  // chains through the original .tsx — debugger steps land on user JSX,
  // not compiler output.
  let inputSourceMap: string | undefined;

  if (isTsx) {
    if (mode === 'dom-runtime') {
      // New pipeline: emit imperative DOM code → @flint/dom-runtime helpers.
      // The remaining JSX (if any — fragments inside non-compilable subtrees)
      // still falls through SWC's react transform as a runtime jsx() fallback.
      const pre = compileDomRuntime(source, { filename: opts.filename });
      if (pre.transformed) {
        source = pre.code;
        if (pre.map) inputSourceMap = pre.map;
      }
    } else if (opts.jsxTemplatePrecompile !== false) {
      // Default pipeline: fold JSX subtrees into `_$html` tagged templates.
      const pre = precompileJsxToTemplate(source, opts.filename);
      if (pre.transformed) source = pre.code;
    }
  }

  const result = await swcTransform(source, {
    filename: opts.filename,
    sourceMaps: true,
    ...(inputSourceMap ? { inputSourceMap } : {}),
    isModule: true,
    jsc: {
      parser: {
        syntax: 'typescript',
        tsx: isTsx,
        decorators: true,
      },
      target: 'es2022',
      transform: {
        decoratorVersion: '2022-03',
        ...(isTsx ? {
          react: {
            runtime: 'automatic',
            importSource: '@flint/core',
            development: !opts.isProd,
            // Flint uses namespaced JSX attributes (`bind:value`, `style:--var`)
            // for two-way binding and reactive CSS variables. Without this the
            // SWC react transform rejects them with "JSX Namespace is disabled".
            throwIfNamespace: false,
          },
        } : {}),
      },
    },
  });
  return { code: result.code, map: result.map };
}
