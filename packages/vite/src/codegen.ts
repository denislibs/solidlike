import { relative, resolve } from 'node:path';
import { generate, validateJsxTags } from '@flint/jsx-codegen';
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

  // JSX static validation: every dashed JSX tag in a component's body must
  // resolve to a class listed in its `imports: [...]`. Soft warnings — we
  // log, never fail the build (tags from external packages legitimately
  // can't be resolved by the scanner).
  const issues = validateJsxTags(result.decls);
  if (issues.length > 0) {
    const notImported = issues.filter(i => i.reason === 'not-imported');
    const unknown = issues.filter(i => i.reason === 'unknown');
    if (notImported.length > 0) {
      logger(`flint:codegen — ${notImported.length} JSX tag(s) used without imports declaration:`);
      for (const i of notImported) {
        const file = relative(c.src, i.component.filePath);
        logger(`  <${i.tag}> in <${i.component.selector}> (${file}) — add ${i.owningClass} to imports: [...]`);
      }
    }
    // Skip `unknown` warnings here — too noisy for typical projects with
    // cross-package tags. Callers that want them can invoke validateJsxTags
    // directly.
    void unknown;
  }
  return result.decls.length;
}
