import { watch, type FSWatcher } from 'node:fs';
import { relative } from 'node:path';
import type { Plugin, UserConfig, ResolvedConfig, ViteDevServer, HmrContext, ModuleNode } from 'vite';
import checker from 'vite-plugin-checker';
import { resolveCodegen, runCodegen, type ResolvedCodegen } from './codegen.js';
import { containsComponentDecorator } from './detect-component.js';
import { transformWithSwc } from './swc-transform.js';

export interface JSXCodegenOptions {
  /** Source directory to scan for @Component decorators. Default: 'src'. */
  src?: string;
  /** Output .d.ts file. Default: 'src/flint-jsx.d.ts'. */
  out?: string;
  /** Module specifier to augment. Default: '@flint/core/jsx-runtime'. */
  module?: string;
}

export interface TypecheckOptions {
  /** Path (relative to project root) to the tsconfig. Default: `tsconfig.json`. */
  tsconfigPath?: string;
  /** Show errors in the browser overlay. Default: true. */
  overlay?: boolean;
}

export interface FlintPluginOptions {
  /**
   * Codegen for typed Custom Elements.
   * - `true` (default): scan `./src` → write `./src/flint-jsx.d.ts`
   * - object: customize src/out/module
   * - `false`: don't run codegen (consumer maintains the .d.ts by hand)
   */
  jsxCodegen?: boolean | JSXCodegenOptions;

  /**
   * JSX compilation target. Default: `'template'`.
   *
   * - `'template'`: JSX is folded into `_$html` tagged-template literals and
   *   runs through the existing @flint/template parser + parts pipeline. No
   *   extra runtime deps. Backwards-compatible.
   *
   * - `'dom-runtime'`: JSX is compiled into specialised imperative DOM code
   *   that calls helpers from `@flint/dom-runtime` directly. Solid-grade fast
   *   path: no template parsing at runtime, no Part allocation, point-update
   *   effects only. Requires `@flint/dom-runtime` as a dependency.
   */
  jsxMode?: 'template' | 'dom-runtime';

  /**
   * Force-reload the browser when a file containing `@Component` changes,
   * instead of attempting partial HMR. Default: true. See Sprint C docs.
   *
   * Non-`@Component` files (services, utils, signals) get standard Vite HMR
   * either way — this only affects component reload behaviour.
   */
  reloadOnComponentChange?: boolean;

  /**
   * Background `tsc --noEmit` on save, with errors surfaced in Vite's
   * browser overlay. Powered by `vite-plugin-checker`.
   *
   * - `true` (default in dev): run typecheck, show errors in overlay
   * - object: customize tsconfig path / overlay behaviour
   * - `false`: disable — code editor TypeScript will still flag issues, but
   *   nothing surfaces in the browser
   */
  typecheck?: boolean | TypecheckOptions;
}

/**
 * Vite plugin for Flint apps.
 *
 * - Sets up automatic JSX runtime (`jsxImportSource: '@flint/core'`)
 * - Runs `@flint/jsx-codegen` programmatically (once on build, watched on dev)
 * - Forces full-page reload when a file containing `@Component` is edited
 *
 * Usage in vite.config.ts:
 *
 *   import { defineConfig } from 'vite';
 *   import { flint } from '@flint/vite';
 *
 *   export default defineConfig({ plugins: [flint()] });
 */
export function flint(options: FlintPluginOptions = {}): Plugin[] {
  let resolved: ResolvedConfig | null = null;
  let codegenCfg: ResolvedCodegen | null = null;
  let watcher: FSWatcher | null = null;
  let pendingRegen: NodeJS.Timeout | null = null;

  function log(msg: string): void {
    if (resolved) resolved.logger.info(msg, { timestamp: true });
    else console.log(msg);
  }

  const mainPlugin: Plugin = {
    name: 'flint',
    enforce: 'pre',

    config(): UserConfig {
      // Disable Vite's built-in esbuild transform for .ts/.tsx files — our
      // own SWC transform (in the `transform` hook below) handles both JSX
      // automatic runtime and TC39 Stage-3 decorators in a single pass.
      // esbuild only implements legacy `experimentalDecorators`, which fails
      // on Flint's `@Component(...)` syntax.
      return {
        esbuild: false,
      };
    },

    async transform(code: string, id: string) {
      // Strip any querystring (Vite adds `?v=...`, `?import` etc.) before
      // matching the extension.
      const filename = id.split('?', 1)[0]!;
      if (!/\.(ts|tsx)$/.test(filename)) return null;
      // Skip files in node_modules — they're either already JS or pre-bundled.
      if (filename.includes('/node_modules/')) return null;
      const out = await transformWithSwc({
        source: code,
        filename,
        isProd: resolved?.command === 'build' && resolved.mode === 'production',
        jsxMode: options.jsxMode ?? 'template',
      });
      return { code: out.code, map: out.map ?? null };
    },

    configResolved(config) {
      resolved = config;
      codegenCfg = resolveCodegen(options.jsxCodegen, config.root);
      // Run codegen once at config resolution — covers `vite build` (no dev
      // server) and the start of `vite dev` before any modules load.
      if (codegenCfg) {
        try { runCodegen(codegenCfg, log); }
        catch (e) {
          log(`flint:codegen — initial run failed: ${(e as Error).message}`);
        }
      }
    },

    async handleHotUpdate(ctx: HmrContext): Promise<ModuleNode[] | undefined> {
      // Tier-1 HMR strategy: if a changed file declares `@Component(...)`,
      // we can't safely hot-swap the class (customElements.define is a
      // singleton — re-defining throws, and re-renders on existing instances
      // would corrupt private-field state). Force a full page reload instead.
      // Non-Component files get Vite's default HMR (returning undefined
      // means "use default handling").
      if (options.reloadOnComponentChange === false) return undefined;
      if (!/\.(ts|tsx)$/.test(ctx.file)) return undefined;
      try {
        const text = await ctx.read();
        if (!containsComponentDecorator(text)) return undefined;
        log(`flint: full reload — ${relative(resolved?.root ?? '', ctx.file)} contains @Component`);
        ctx.server.ws.send({ type: 'full-reload' });
        return [];
      } catch {
        return undefined; // unreadable — let Vite decide
      }
    },

    configureServer(server: ViteDevServer) {
      if (!codegenCfg) return;
      const cfg = codegenCfg;
      // Watch the src directory for any .ts/.tsx change. Even mid-file edits
      // could add/remove a @Component decorator, so we don't try to be clever
      // about which file changed — debounce + rerun the whole scan.
      watcher = watch(cfg.src, { recursive: true }, (_event, filename) => {
        if (!filename) return;
        if (!/\.(ts|tsx)$/.test(filename)) return;
        // Don't loop on our own output file
        if (filename.endsWith('flint-jsx.d.ts')) return;
        if (pendingRegen) clearTimeout(pendingRegen);
        pendingRegen = setTimeout(() => {
          pendingRegen = null;
          try { runCodegen(cfg, log); }
          catch (e) {
            log(`flint:codegen — rerun failed: ${(e as Error).message}`);
          }
        }, 120);
      });
      const display = relative(resolved!.root, cfg.src) || '.';
      log(`flint:codegen — watching ${display}`);

      // Clean up on server close
      const closeOriginal = server.close.bind(server);
      server.close = async () => closeOriginal().finally(() => {
        if (watcher) { watcher.close(); watcher = null; }
        if (pendingRegen) { clearTimeout(pendingRegen); pendingRegen = null; }
      });
    },
  };

  // Composition: the user adds `flint()` once; we return whatever side plugins
  // (typecheck, future codegen-as-plugin, etc.) make sense alongside the main
  // plugin. Vite accepts Plugin[] in its `plugins` field and flattens.
  const plugins: Plugin[] = [mainPlugin];

  if (options.typecheck !== false) {
    const typecheckOpts = options.typecheck === true || options.typecheck === undefined
      ? {}
      : options.typecheck;
    // vite-plugin-checker runs tsc --noEmit in a worker, surfaces diagnostics
    // in the browser overlay AND the terminal. No client-side typecheck cost
    // since checks happen out-of-band.
    plugins.push(
      checker({
        typescript: {
          ...(typecheckOpts.tsconfigPath !== undefined
            ? { tsconfigPath: typecheckOpts.tsconfigPath }
            : {}),
        },
        overlay: typecheckOpts.overlay ?? true,
        // Don't fail `vite build` on TS errors — production should compile
        // (esbuild/SWC strip types regardless). Errors still show in CI logs.
        enableBuild: false,
      }) as Plugin,
    );
  }

  return plugins;
}

export default flint;
