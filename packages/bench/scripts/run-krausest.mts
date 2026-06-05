/**
 * krausest-style benchmark runner.
 *
 * Drives the in-page harness (window.__krausest__) via Playwright. Each
 * operation is measured WARMUP + ITERATIONS times; warmup runs are
 * discarded; medians + stddev + per-op ratios are reported, plus an
 * overall geometric-mean ratio (the "score" used by js-framework-benchmark).
 *
 * Measurement: in-page double-rAF (see krausest-flint/solid.tsx) — captures
 * script + style + layout + paint cost of each operation. Same protocol for
 * both Flint and Solid, so the comparison is apples-to-apples.
 */
import { spawn } from 'node:child_process';
import { chromium, type Page } from 'playwright';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const browserDir = resolve(__dirname, '..', 'browser');

const WARMUP = 1;
const ITERATIONS = 3;
const PER_OP_TIMEOUT_MS = 15_000;

const OPS = [
  'create1k',
  'replace1k',
  'partialUpdate',
  'selectRow',
  'swapRows',
  'removeRow',
  'create10k',
  'appendRows',
  'clearRows',
] as const;
type Op = (typeof OPS)[number];

const OP_LABEL: Record<Op, string> = {
  create1k:      'create 1,000 rows',
  replace1k:     'replace all 1,000 rows',
  partialUpdate: 'partial update (every 10th)',
  selectRow:     'select row',
  swapRows:      'swap rows',
  removeRow:     'remove row',
  create10k:     'create 10,000 rows',
  appendRows:    'append 1,000 to 10,000',
  clearRows:     'clear 1,000 rows',
};

interface OpResult {
  op: Op;
  median: number;
  mean: number;
  stddev: number;
  min: number;
  max: number;
}

function statsOf(samples: number[]): Omit<OpResult, 'op'> {
  const sorted = [...samples].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)]!;
  const mean = samples.reduce((s, v) => s + v, 0) / samples.length;
  const variance =
    samples.reduce((s, v) => s + (v - mean) * (v - mean), 0) / samples.length;
  return {
    median,
    mean,
    stddev: Math.sqrt(variance),
    min: sorted[0]!,
    max: sorted[sorted.length - 1]!,
  };
}

function geomean(values: number[]): number {
  if (values.length === 0) return 0;
  let logSum = 0;
  for (const v of values) logSum += Math.log(v);
  return Math.exp(logSum / values.length);
}

async function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, rej) => {
    timer = setTimeout(() => rej(new Error(`${label} timed out after ${ms}ms`)), ms);
  });
  try { return await Promise.race([p, timeout]); }
  finally { if (timer) clearTimeout(timer); }
}

async function runFramework(page: Page, label: string): Promise<OpResult[]> {
  const results: OpResult[] = [];
  for (const op of OPS) {
    process.stdout.write(`  [${label}] ${OP_LABEL[op].padEnd(28)} `);
    const samples: number[] = [];
    try {
      // Warmup
      for (let i = 0; i < WARMUP; i++) {
        await withTimeout(
          page.evaluate(
            async ([op]) => {
              const k = (window as unknown as { __krausest__: KrausestApi }).__krausest__;
              await k.setup(op as never);
              await k.measureOnce(op as never);
            },
            [op],
          ),
          PER_OP_TIMEOUT_MS,
          `${label}/${op} warmup ${i}`,
        );
        process.stdout.write('.');
      }
      for (let i = 0; i < ITERATIONS; i++) {
        const ms = await withTimeout(
          page.evaluate(
            async ([op]) => {
              const k = (window as unknown as { __krausest__: KrausestApi }).__krausest__;
              await k.setup(op as never);
              return k.measureOnce(op as never);
            },
            [op],
          ),
          PER_OP_TIMEOUT_MS,
          `${label}/${op} iter ${i}`,
        );
        samples.push(ms);
        process.stdout.write('•');
      }
      const s = statsOf(samples);
      results.push({ op, ...s });
      process.stdout.write(` ${s.median.toFixed(2).padStart(7)}ms  (σ ${s.stddev.toFixed(2)})\n`);
    } catch (err) {
      process.stdout.write(`\n  [${label}] ${op}: FAILED — ${(err as Error).message}\n`);
      results.push({ op, median: NaN, mean: NaN, stddev: NaN, min: NaN, max: NaN });
    }
  }
  return results;
}

interface KrausestApi {
  setup(op: string): Promise<void>;
  measureOnce(op: string): Promise<number>;
  rowCount(): number;
}

function fmt(n: number, w = 7): string {
  return n.toFixed(2).padStart(w);
}

interface FrameworkResults {
  label: string;
  results: OpResult[];
}

function printTable(all: FrameworkResults[]): void {
  console.log('\n┌────────────────────────────────────────────────────────────────────────────────────────');
  console.log('│ krausest-style — Chrome via Playwright');
  console.log('│ Each op: ' + WARMUP + ' warmup + ' + ITERATIONS + ' iterations, median over runs');
  console.log('│ Measurement: in-page double-rAF (after-paint)');
  console.log('└────────────────────────────────────────────────────────────────────────────────────────');

  const labelWidth = 26;
  const colWidth = 10;
  // Header.
  let header = 'op'.padEnd(labelWidth);
  for (const f of all) header += '  ' + f.label.padStart(colWidth);
  console.log(header);
  console.log('─'.repeat(header.length));

  // One row per op.
  const byFwOp = new Map<string, Map<Op, OpResult>>();
  for (const fw of all) byFwOp.set(fw.label, new Map(fw.results.map((r) => [r.op, r])));

  // Per-op output: highlight the best (lowest median) framework on each row.
  for (const op of OPS) {
    let line = OP_LABEL[op].padEnd(labelWidth);
    let best = Infinity;
    for (const fw of all) {
      const r = byFwOp.get(fw.label)!.get(op)!;
      if (Number.isFinite(r.median) && r.median < best) best = r.median;
    }
    for (const fw of all) {
      const r = byFwOp.get(fw.label)!.get(op)!;
      const ms = Number.isFinite(r.median) ? r.median.toFixed(1) + 'ms' : 'FAIL';
      const cell = ms.padStart(colWidth);
      // Highlight best with brackets so it survives non-color terminals.
      const isBest = Number.isFinite(r.median) && Math.abs(r.median - best) < 0.05;
      line += '  ' + (isBest ? '*' + cell.slice(1) : cell);
    }
    console.log(line);
  }
  console.log('─'.repeat(header.length));

  // Geomean row: each framework's geomean of (median / vanilla.median) — i.e.
  // a "slowdown factor" relative to the vanilla baseline. Lower is better.
  // If no vanilla framework is present, fall back to geomean of raw medians.
  const vanillaResults = all.find((f) => f.label === 'vanilla');
  if (vanillaResults) {
    const vmap = new Map(vanillaResults.results.map((r) => [r.op, r.median]));
    let line = 'geomean vs vanilla'.padEnd(labelWidth);
    for (const fw of all) {
      const ratios: number[] = [];
      for (const r of fw.results) {
        const v = vmap.get(r.op);
        if (v && Number.isFinite(v) && Number.isFinite(r.median) && v > 0) {
          ratios.push(r.median / v);
        }
      }
      const g = geomean(ratios);
      line += '  ' + (g.toFixed(2) + 'x').padStart(colWidth);
    }
    console.log(line);
    console.log('  (1.00x = vanilla baseline; smaller is closer to bare DOM)');
  }
}

const vite = spawn('npx', ['vite', '--config', resolve(browserDir, 'vite.config.ts'), '--port', '5400'], {
  cwd: browserDir,
  stdio: ['ignore', 'pipe', 'pipe'],
});

let url = '';
const ready = new Promise<string>((resolveReady, rejectReady) => {
  const timeout = setTimeout(() => rejectReady(new Error('vite did not start in 20s')), 20000);
  vite.stdout?.on('data', (chunk) => {
    const out = chunk.toString();
    process.stdout.write('[vite] ' + out);
    const m = out.match(/Local:\s+(http:\/\/[^\s]+)/);
    if (m && !url) {
      url = m[1]!;
      clearTimeout(timeout);
      resolveReady(url);
    }
  });
  vite.stderr?.on('data', (chunk) => process.stderr.write('[vite-err] ' + chunk.toString()));
});

const cleanup = (): void => {
  try { vite.kill('SIGTERM'); } catch { /* ignore */ }
};
process.on('SIGINT', () => { cleanup(); process.exit(130); });
process.on('exit', cleanup);

try {
  await ready;
  console.log(`\nVite ready at ${url}\nLaunching headless Chrome…\n`);

  const browser = await chromium.launch({
    headless: true,
    args: ['--disable-background-timer-throttling', '--js-flags=--expose-gc'],
  });

  async function runOne(htmlPath: string, label: string): Promise<OpResult[]> {
    const page = await browser.newPage();
    page.setDefaultTimeout(30_000);
    page.on('console', (msg) => { if (msg.type() === 'error') console.error(`[${label}-err]`, msg.text()); });
    page.on('pageerror', (err) => console.error(`[${label}-err]`, err.message));
    // `networkidle` never fires with Vite (HMR websocket stays open) — use
    // `domcontentloaded` and wait for the harness install ourselves.
    await page.goto(url + htmlPath, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => '__krausest__' in window, { timeout: 30_000 });
    console.log(`\n[${label}] harness ready, running ${OPS.length} ops × (${WARMUP}+${ITERATIONS})…`);
    const r = await runFramework(page, label);
    await page.close();
    return r;
  }

  const frameworks: Array<{ label: string; htmlPath: string }> = [
    { label: 'flint',   htmlPath: 'krausest-flint.html' },
    { label: 'solid',   htmlPath: 'krausest-solid.html' },
    { label: 'svelte',  htmlPath: 'krausest-svelte.html' },
    { label: 'vue',     htmlPath: 'krausest-vue.html' },
    { label: 'preact',  htmlPath: 'krausest-preact.html' },
    { label: 'react',   htmlPath: 'krausest-react.html' },
    { label: 'vanilla', htmlPath: 'krausest-vanilla.html' },
  ];

  const all: FrameworkResults[] = [];
  for (const fw of frameworks) {
    try {
      const results = await runOne(fw.htmlPath, fw.label);
      all.push({ label: fw.label, results });
    } catch (err) {
      console.error(`[${fw.label}] runner failed:`, (err as Error).message);
      // Emit a placeholder so the table still lines up.
      all.push({
        label: fw.label,
        results: OPS.map((op) => ({ op, median: NaN, mean: NaN, stddev: NaN, min: NaN, max: NaN })),
      });
    }
  }
  await browser.close();

  printTable(all);
} catch (err) {
  console.error('Bench run failed:', err);
  process.exitCode = 1;
} finally {
  cleanup();
}
