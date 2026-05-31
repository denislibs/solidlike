/**
 * Same keyed-list scenarios as keyed-runner.ts, but written in Solid.
 * For an apples-to-apples comparison the harness, ITER count, N, and
 * timing methodology are identical.
 */
import { createSignal, For } from 'solid-js';
import { render } from 'solid-js/web';

const N = 1000;
const ITER = 30;

interface Row { id: number; label: string }

let nextId = 1;
function buildRows(count: number): Row[] {
  const out: Row[] = [];
  for (let i = 0; i < count; i++) {
    out.push({ id: nextId++, label: `row-${nextId}` });
  }
  return out;
}

interface Result { name: string; medianMs: number; minMs: number; maxMs: number; samples: number }

async function measure(name: string, setup: () => void, op: () => void): Promise<Result> {
  for (let i = 0; i < 3; i++) { setup(); op(); await Promise.resolve(); await Promise.resolve(); }

  const times: number[] = [];
  for (let i = 0; i < ITER; i++) {
    setup();
    const t0 = performance.now();
    op();
    await Promise.resolve();
    await Promise.resolve();
    const t1 = performance.now();
    times.push(t1 - t0);
  }
  times.sort((a, b) => a - b);
  return {
    name,
    medianMs: times[Math.floor(times.length / 2)]!,
    minMs: times[0]!,
    maxMs: times[times.length - 1]!,
    samples: times.length,
  };
}

async function run() {
  const host = document.getElementById('host') as HTMLElement;
  const results: Result[] = [];

  // For the reusable list we keep a single signal across iterations and
  // a single render() owner. setupList() resets state inside.
  let setRows: (next: Row[]) => Row[];
  let dispose: (() => void) | null = null;

  const setupList = () => {
    if (dispose) dispose();
    host.replaceChildren();
    const [rows, _setRows] = createSignal<Row[]>(buildRows(N));
    setRows = _setRows;
    dispose = render(
      () => (
        <ul>
          <For each={rows()}>{(r) => <li>{r.label}</li>}</For>
        </ul>
      ),
      host,
    );
  };

  // ─── create ──────────────────────────────────────────────────────
  results.push(await measure(
    `create ${N} rows`,
    () => { if (dispose) { dispose(); dispose = null; } host.replaceChildren(); },
    () => {
      const [rows] = createSignal(buildRows(N));
      dispose = render(
        () => (
          <ul>
            <For each={rows()}>{(r) => <li>{r.label}</li>}</For>
          </ul>
        ),
        host,
      );
    },
  ));

  results.push(await measure(
    `replace ${N} rows (new ids)`,
    setupList,
    () => { setRows(buildRows(N)); },
  ));

  results.push(await measure(
    `swap rows 1 ↔ ${N - 2}`,
    setupList,
    () => {
      setRows((prev) => {
        const copy = prev.slice();
        const tmp = copy[1]!;
        copy[1] = copy[N - 2]!;
        copy[N - 2] = tmp;
        return copy;
      });
    },
  ));

  results.push(await measure(
    `reverse ${N} rows`,
    setupList,
    () => { setRows((prev) => prev.slice().reverse()); },
  ));

  results.push(await measure(
    `append 100 to ${N}`,
    setupList,
    () => { setRows((prev) => [...prev, ...buildRows(100)]); },
  ));

  results.push(await measure(
    `clear ${N} rows`,
    setupList,
    () => { setRows([]); },
  ));

  if (dispose) dispose();

  // Render results
  const status = document.getElementById('status')!;
  const pre = document.getElementById('results')!;
  const lines = ['name'.padEnd(28) + 'median'.padStart(10) + 'min'.padStart(10) + 'max'.padStart(10)];
  lines.push('─'.repeat(58));
  for (const r of results) {
    lines.push(
      r.name.padEnd(28) +
      (r.medianMs.toFixed(2) + 'ms').padStart(10) +
      (r.minMs.toFixed(2) + 'ms').padStart(10) +
      (r.maxMs.toFixed(2) + 'ms').padStart(10),
    );
  }
  pre.textContent = lines.join('\n');
  status.textContent = `Done. ${ITER} iterations each.`;

  (window as any).__results__ = results;
  (window as any).__done__ = true;
}

run();
