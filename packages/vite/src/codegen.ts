import { resolve } from 'node:path';
import { generate } from '@flint/jsx-codegen';
import type { JSXCodegenOptions } from './index.js';

export interface ResolvedCodegen {
  src: string;
  out: string;
  module: string;
}

/** Normalize user-supplied options to absolute paths + defaults. */
export function resolveCodegen(
  opt: boolean | JSXCodegenOptions | undefined,
  projectRoot: string,
): ResolvedCodegen | null {
  if (opt === false) return null;
  const o = (opt === true || opt === undefined) ? {} : opt;
  return {
    src: resolve(projectRoot, o.src ?? 'src'),
    out: resolve(projectRoot, o.out ?? 'src/flint-jsx.d.ts'),
    module: o.module ?? '@flint/core/jsx-runtime',
  };
}

/** Run codegen once, log a one-liner summary, return how many components
 *  were found. Errors propagate — Vite will surface them in the server log. */
export function runCodegen(c: ResolvedCodegen, logger: (msg: string) => void): number {
  const t0 = Date.now();
  const result = generate({ src: c.src, out: c.out, module: c.module });
  const elapsed = Date.now() - t0;
  logger(
    `flint:codegen — wrote ${result.decls.length} component(s) to ${c.out} (${elapsed}ms)`,
  );
  if (result.conflicts.size > 0) {
    logger(`flint:codegen — WARNING: ${result.conflicts.size} duplicate selector(s)`);
    for (const [sel, list] of result.conflicts) {
      logger(`  ${sel}:`);
      for (const d of list) logger(`    - ${d.className} (${d.filePath})`);
    }
  }
  return result.decls.length;
}
