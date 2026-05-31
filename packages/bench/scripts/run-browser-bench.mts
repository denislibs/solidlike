/**
 * Boots Vite serving browser/index.html, opens it via Playwright, waits for
 * the benchmark to finish, then prints the results table.
 */
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const browserDir = resolve(__dirname, '..', 'browser');

console.log('Starting vite in', browserDir);

const vite = spawn('npx', ['vite', '--config', resolve(browserDir, 'vite.config.ts'), '--port', '5300'], {
  cwd: browserDir,
  stdio: ['ignore', 'pipe', 'pipe'],
});

let url = '';
const ready = new Promise<string>((resolveReady, rejectReady) => {
  const timeout = setTimeout(() => rejectReady(new Error('vite did not start in 15s')), 15000);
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

const cleanup = () => {
  try { vite.kill('SIGTERM'); } catch {}
};
process.on('SIGINT', () => { cleanup(); process.exit(130); });
process.on('exit', cleanup);

try {
  await ready;
  console.log(`\nVite ready at ${url}\nLaunching headless Chrome…`);

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.error('[page-err]', msg.text());
  });
  page.on('pageerror', (err) => console.error('[page-err]', err.message));

  async function runOne(path: string, label: string) {
    const page = await browser.newPage();
    page.on('console', (msg) => { if (msg.type() === 'error') console.error(`[${label}-err]`, msg.text()); });
    page.on('pageerror', (err) => console.error(`[${label}-err]`, err.message));
    await page.goto(url + path, { waitUntil: 'networkidle' });
    console.log(`${label}: page loaded, waiting for results…`);
    await page.waitForFunction(() => (window as any).__done__ === true, { timeout: 120_000 });
    const r = await page.evaluate(() => (window as any).__results__);
    await page.close();
    return r as Array<{ name: string; medianMs: number; minMs: number; maxMs: number }>;
  }

  const flintResults = await runOne('', 'flint');
  const solidResults = await runOne('solid.html', 'solid');
  await browser.close();

  console.log('\n┌──────────────────────────────────────────────────────────────────────────');
  console.log('│ Keyed list (N=1000) — Flint vs Solid in REAL Chrome — median over 30 runs');
  console.log('└──────────────────────────────────────────────────────────────────────────');
  const head = 'name'.padEnd(30) + 'Flint'.padStart(12) + 'Solid'.padStart(12) + 'ratio'.padStart(10);
  console.log(head);
  console.log('─'.repeat(head.length));
  for (let i = 0; i < flintResults.length; i++) {
    const f = flintResults[i]!;
    const s = solidResults[i]!;
    const ratio = (f.medianMs / s.medianMs).toFixed(2);
    const ratioStr = ratio + '×';
    const color =
      f.medianMs <= s.medianMs * 1.05 ? '\x1b[32m' :
      f.medianMs <= s.medianMs * 1.5 ? '' : '\x1b[33m';
    console.log(
      color +
      f.name.padEnd(30) +
      (f.medianMs.toFixed(2) + 'ms').padStart(12) +
      (s.medianMs.toFixed(2) + 'ms').padStart(12) +
      ratioStr.padStart(10) +
      '\x1b[0m',
    );
  }
  console.log('\n  ratio = Flint / Solid  (1.00× = equal, <1 = Flint faster, >1 = Solid faster)\n');
} finally {
  cleanup();
}

process.exit(0);
