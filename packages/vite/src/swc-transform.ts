import { transform as swcTransform } from '@swc/core';
import { precompileJsxToTemplate } from './jsx-template-precompile.js';

/**
 * Transform a TypeScript / TSX source through SWC.
 *
 * Why SWC and not Vite's built-in esbuild? esbuild only implements the legacy
 * `experimentalDecorators` TC39 stage-1 spec, not the Stage-3 native decorators
 * Flint targets (TS 5.0+). A `@Component(...)` decorator passes through
 * esbuild as a syntax error in the browser. SWC supports the 2022-03 spec
 * and the only mature transformer that does.
 *
 * We still go through esbuild for jsxImportSource — but only as a config
 * value; the actual JSX transform here goes through SWC in the same pass
 * as the decorator transform so we emit one cohesive ESM module per file.
 *
 * Two-pass for .tsx:
 *   1. TypeScript AST pre-pass — fold compilable JSX subtrees into tagged
 *      `_$html` templates (same runtime fast path as `html\`\``).
 *   2. SWC main pass — TypeScript + decorators + jsx() factory for the
 *      remaining JSX (PascalCase components, spread, etc.).
 */
export interface SwcOpts {
  /** Source code as a string. */
  source: string;
  /** File path (used for source maps + extension-based config). */
  filename: string;
  /** Production mode — minify + drop dev-only JSX info. */
  isProd: boolean;
  /** Disable the JSX→template precompile pass. */
  jsxTemplatePrecompile?: boolean;
}

export interface SwcOut {
  code: string;
  map: string | undefined;
}

export async function transformWithSwc(opts: SwcOpts): Promise<SwcOut> {
  const isTsx = opts.filename.endsWith('.tsx');
  let source = opts.source;
  if (isTsx && opts.jsxTemplatePrecompile !== false) {
    const pre = precompileJsxToTemplate(source, opts.filename);
    if (pre.transformed) source = pre.code;
  }
  const result = await swcTransform(source, {
    filename: opts.filename,
    sourceMaps: true,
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
