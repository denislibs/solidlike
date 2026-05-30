#!/usr/bin/env node
import { watch } from 'node:fs';
import { resolve } from 'node:path';
import { generate } from './index.js';

interface Args {
  src: string;
  out: string;
  module?: string;
  watchMode: boolean;
  help: boolean;
}

function parseArgs(argv: string[]): Args {
  let src = './src';
  let out = './flint-jsx.d.ts';
  let module: string | undefined;
  let watchMode = false;
  let help = false;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    switch (a) {
      case '--src':       src = argv[++i] ?? src; break;
      case '--out':       out = argv[++i] ?? out; break;
      case '--module':    module = argv[++i]; break;
      case '--watch':     watchMode = true; break;
      case '-h':
      case '--help':      help = true; break;
      default:
        console.error(`Unknown flag: ${a}`);
        process.exit(2);
    }
  }
  return { src, out, watchMode, help, ...(module !== undefined ? { module } : {}) };
}

function printUsage(): void {
  console.log(`flint-jsx-codegen — generate JSX intrinsic types from @Component decorators

Usage:
  flint-jsx-codegen [--src <dir>] [--out <file>] [--module <spec>] [--watch]

Options:
  --src <dir>      Source directory to scan recursively (default: ./src)
  --out <file>     Output .d.ts file (default: ./flint-jsx.d.ts)
  --module <spec>  Module to augment (default: '@flint/core/jsx-runtime')
  --watch          Re-run on source file changes
  -h, --help       Show this help`);
}

function runOnce(args: Args): void {
  const t0 = Date.now();
  const r = generate({ src: args.src, out: args.out, ...(args.module !== undefined ? { module: args.module } : {}) });
  const elapsed = Date.now() - t0;
  console.log(`flint-jsx-codegen: wrote ${r.decls.length} component(s) to ${r.outPath} (${elapsed}ms)`);
  if (r.conflicts.size > 0) {
    console.warn(`Warning: ${r.conflicts.size} duplicate selector(s) found:`);
    for (const [sel, list] of r.conflicts) {
      console.warn(`  ${sel}:`);
      for (const d of list) console.warn(`    - ${d.className} in ${d.filePath}`);
    }
  }
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) { printUsage(); return; }

  runOnce(args);

  if (args.watchMode) {
    const srcAbs = resolve(args.src);
    console.log(`flint-jsx-codegen: watching ${srcAbs}`);
    let pending: NodeJS.Timeout | null = null;
    watch(srcAbs, { recursive: true }, (_event, filename) => {
      if (!filename) return;
      if (!/\.(ts|tsx)$/.test(filename)) return;
      if (pending) clearTimeout(pending);
      pending = setTimeout(() => { pending = null; runOnce(args); }, 100);
    });
  }
}

main();
