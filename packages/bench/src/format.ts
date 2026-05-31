import type { Bench } from 'tinybench';

const RESET = '\x1b[0m';
const BOLD = '\x1b[1m';
const DIM = '\x1b[2m';
const GREEN = '\x1b[32m';
const YELLOW = '\x1b[33m';
const CYAN = '\x1b[36m';

function pad(s: string, width: number, align: 'left' | 'right' = 'left'): string {
  if (s.length >= width) return s;
  return align === 'right' ? s.padStart(width) : s.padEnd(width);
}

function fmtHz(hz: number): string {
  if (hz >= 1e6) return (hz / 1e6).toFixed(2) + 'M';
  if (hz >= 1e3) return (hz / 1e3).toFixed(2) + 'k';
  return hz.toFixed(2);
}

function fmtTime(ms: number): string {
  if (ms < 0.001) return (ms * 1_000_000).toFixed(1) + 'ns';
  if (ms < 1) return (ms * 1000).toFixed(2) + 'µs';
  if (ms < 1000) return ms.toFixed(2) + 'ms';
  return (ms / 1000).toFixed(2) + 's';
}

export function printResults(b: Bench, title: string): void {
  // Determine the fastest baseline for relative speedup. Skip tasks with
  // a missing or NaN hz (async benches that errored mid-run).
  const valid = b.tasks.filter(
    (t) => t.result && typeof t.result.hz === 'number' && Number.isFinite(t.result.hz),
  );
  if (valid.length === 0) {
    console.log('\n' + BOLD + CYAN + title + RESET);
    console.log(DIM + '(no successful runs)' + RESET);
    return;
  }
  const fastest = valid.reduce((a, b) => (a.result!.hz > b.result!.hz ? a : b));

  const nameWidth = Math.max(20, ...b.tasks.map((t) => t.name.length));
  console.log();
  console.log(BOLD + CYAN + title + RESET);
  console.log(DIM + '─'.repeat(nameWidth + 52) + RESET);
  console.log(
    pad('name', nameWidth) +
      pad('ops/sec', 12, 'right') +
      pad('mean', 12, 'right') +
      pad('samples', 10, 'right') +
      pad('rel', 8, 'right'),
  );
  console.log(DIM + '─'.repeat(nameWidth + 52) + RESET);

  for (const t of b.tasks) {
    const r = t.result;
    if (!r || typeof r.hz !== 'number' || !Number.isFinite(r.hz)) {
      console.log(pad(t.name, nameWidth) + DIM + ' (no result)' + RESET);
      continue;
    }
    const rel = (r.hz / fastest.result!.hz).toFixed(2) + 'x';
    const color = t === fastest ? GREEN : r.hz < fastest.result!.hz * 0.3 ? YELLOW : '';
    console.log(
      color +
        pad(t.name, nameWidth) +
        pad(fmtHz(r.hz), 12, 'right') +
        pad(fmtTime(r.mean), 12, 'right') +
        pad(String(r.samples.length), 10, 'right') +
        pad(rel, 8, 'right') +
        RESET +
        DIM +
        '  ±' +
        r.rme.toFixed(2) +
        '%' +
        RESET,
    );
  }
  console.log();
}
