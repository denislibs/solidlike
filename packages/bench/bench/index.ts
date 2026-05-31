/**
 * Runs all benchmark suites in sequence. For focused runs use the
 * package.json scripts (`pnpm bench:signal`, etc.).
 */
import '../src/dom-setup.js';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const suites = ['signal.bench.ts', 'mount.bench.ts', 'keyed.bench.ts'];

for (const s of suites) {
  const file = resolve(__dirname, s);
  console.log('\n┌─────────────────────────────────────────────────');
  console.log('│  ' + s);
  console.log('└─────────────────────────────────────────────────');
  const r = spawnSync('tsx', [file], { stdio: 'inherit' });
  if (r.status !== 0) {
    console.error(`Suite ${s} failed.`);
  }
}
