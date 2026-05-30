import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { scanDirectory, findConflicts } from './scan.js';
import type { ComponentDecl } from './scan.js';
import { emitDeclarations } from './emit.js';
import type { EmitOptions } from './emit.js';

export interface GenerateOptions {
  /** Root source directory to scan recursively. */
  src: string;
  /** Output .d.ts file. */
  out: string;
  /** Module specifier to augment. Default: `'@flint/core/jsx-runtime'`. */
  module?: string;
  /** Header comment override. */
  header?: string;
}

export interface GenerateResult {
  decls: ComponentDecl[];
  conflicts: Map<string, ComponentDecl[]>;
  written: boolean;
  outPath: string;
}

/** End-to-end: scan a directory, generate the .d.ts, write it to disk.
 *  Returns the parsed declarations and any selector conflicts (caller can
 *  decide to warn / fail). */
export function generate(options: GenerateOptions): GenerateResult {
  const srcAbs = resolve(options.src);
  const outAbs = resolve(options.out);

  const decls = scanDirectory(srcAbs);
  const conflicts = findConflicts(decls);

  const emitOpts: EmitOptions = {
    outFile: outAbs,
    ...(options.module !== undefined ? { module: options.module } : {}),
    ...(options.header !== undefined ? { header: options.header } : {}),
  };
  const text = emitDeclarations(decls, emitOpts);
  mkdirSync(dirname(outAbs), { recursive: true });
  writeFileSync(outAbs, text);

  return { decls, conflicts, written: true, outPath: outAbs };
}

export { scanFile, scanDirectory, findConflicts } from './scan.js';
export { emitDeclarations } from './emit.js';
export { validateJsxTags, formatIssue } from './validate.js';
export type { ComponentDecl, JsxTagUse } from './scan.js';
export type { EmitOptions } from './emit.js';
export type { JsxTagIssue } from './validate.js';
