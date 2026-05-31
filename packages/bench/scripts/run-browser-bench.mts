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

  await page.goto(url, { waitUntil: 'networkidle' });
  console.log('Page loaded, waiting for results…');

  await page.waitForFunction(() => (window as any).__done__ === true, { timeout: 120_000 });

  const results = await page.evaluate(() => (window as any).__results__);
  await browser.close();

  console.log('\n┌─────────────────────────────────────────────────────────────────');
  console.log('│ Keyed list — REAL CHROME (median over 30 runs)');
  console.log('└─────────────────────────────────────────────────────────────────');
  console.log(['name'.padEnd(28), 'median'.padStart(10), 'min'.padStart(10), 'max'.padStart(10)].join(''));
  console.log('─'.repeat(58));
  for (const r of results as Array<{ name: string; medianMs: number; minMs: number; maxMs: number }>) {
    console.log(
      r.name.padEnd(28) +
      (r.medianMs.toFixed(2) + 'ms').padStart(10) +
      (r.minMs.toFixed(2) + 'ms').padStart(10) +
      (r.maxMs.toFixed(2) + 'ms').padStart(10),
    );
  }
} finally {
  cleanup();
}

process.exit(0);
