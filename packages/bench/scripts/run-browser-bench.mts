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
    const diag = await page.evaluate(() => (window as any).__diag__);
    if (diag) {
      console.log(`[${label}-diag]`);
      for (const line of diag) console.log('  ' + line);
    }
    await page.close();
    return r as Array<{ name: string; medianMs: number; minMs: number; maxMs: number }>;
  }

  const flintTplResults = await runOne('', 'flint-tpl');
  const flintJsxResults = await runOne('flint-jsx.html', 'flint-jsx');
  const solidResults = await runOne('solid.html', 'solid');
  await browser.close();

  console.log('\n┌────────────────────────────────────────────────────────────────────────────────────────');
  console.log('│ Keyed list (N=1000) — Chrome via Playwright, median over 30 runs');
  console.log('│ flint-tpl = @flint/template tagged-template path');
  console.log('│ flint-jsx = @flint/jsx-compiler dom-runtime (NEW compiled JSX path)');
  console.log('└────────────────────────────────────────────────────────────────────────────────────────');
  const head = 'name'.padEnd(28)
    + 'flint-tpl'.padStart(11)
    + 'flint-jsx'.padStart(11)
    + 'solid'.padStart(11)
    + 'tpl/sol'.padStart(11)
    + 'jsx/sol'.padStart(11);
  console.log(head);
  console.log('─'.repeat(head.length));
  for (let i = 0; i < flintTplResults.length; i++) {
    const t = flintTplResults[i]!;
    const j = flintJsxResults[i]!;
    const s = solidResults[i]!;
    const ratioTpl = (t.medianMs / s.medianMs).toFixed(2) + '×';
    const ratioJsx = (j.medianMs / s.medianMs).toFixed(2) + '×';
    const color =
      j.medianMs <= s.medianMs * 1.1 ? '\x1b[32m' :
      j.medianMs <= s.medianMs * 1.5 ? '' : '\x1b[33m';
    console.log(
      color
      + t.name.padEnd(28)
      + (t.medianMs.toFixed(2) + 'ms').padStart(11)
      + (j.medianMs.toFixed(2) + 'ms').padStart(11)
      + (s.medianMs.toFixed(2) + 'ms').padStart(11)
      + ratioTpl.padStart(11)
      + ratioJsx.padStart(11)
      + '\x1b[0m',
    );
  }
  console.log('\n  ratio = X / Solid  (1.00× = equal, <1 = X faster, >1 = Solid faster)');
  console.log('  jsx/sol shows the NEW dom-runtime compile path vs Solid.\n');
} finally {
  cleanup();
}

process.exit(0);
