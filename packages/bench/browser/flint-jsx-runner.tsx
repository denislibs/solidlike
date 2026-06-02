/**
 * Keyed-list bench through the @flint/jsx-compiler dom-runtime path.
 * No @Component decorator — keeps esbuild happy for the rest of the bench
 * suite while we test the new compiled-JSX render pipeline.
 *
 * The compiler turns the <For ...> JSX into `_$createComponent(For, ...)`
 * which dispatches through control-flow → `mapArrayKeyed` (keyed reuse),
 * and the resulting Array<Node> flows through `_$insert` (udomdiff +
 * moveBefore where supported).
 */
import { signal, For, type Signal } from '@flint/core';
import '@flint/dom-runtime';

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

// Each setupList() builds a fresh signal so old For-effects (which closed
// over the previous signal) never fire — keeps the swap/append op timing
// bounded to a single render, not N renders.
let rows: Signal<Row[]> = signal<Row[]>([]);

function listView(rowsSignal: Signal<Row[]>): Element {
  // Compiled by @flint/jsx-compiler: <For> becomes _$cc(For, ...) which
  // uses mapArrayKeyed under the hood. `by` is the explicit key fn.
  return (
    <ul>
      <For each={rowsSignal} by={(r: Row) => r.id}>
        {(r: Row) => <li>{r.label}</li>}
      </For>
    </ul>
  ) as unknown as Element;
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

  let mountedEl: Element | null = null;
  const setupList = () => {
    if (mountedEl) { (mountedEl as ChildNode).remove(); mountedEl = null; }
    rows = signal<Row[]>(buildRows(N));
    mountedEl = listView(rows);
    host.appendChild(mountedEl);
  };

  results.push(await measure(
    `create ${N} rows`,
    () => {
      if (mountedEl) { (mountedEl as ChildNode).remove(); mountedEl = null; }
    },
    () => {
      rows = signal<Row[]>(buildRows(N));
      mountedEl = listView(rows);
      host.appendChild(mountedEl);
    },
  ));

  results.push(await measure(
    `replace ${N} rows (new ids)`,
    setupList,
    () => { rows.value = buildRows(N); },
  ));

  results.push(await measure(
    `swap rows 1 ↔ ${N - 2}`,
    setupList,
    () => {
      const copy = rows.value.slice();
      const tmp = copy[1]!;
      copy[1] = copy[N - 2]!;
      copy[N - 2] = tmp;
      rows.value = copy;
    },
  ));

  results.push(await measure(
    `reverse ${N} rows`,
    setupList,
    () => { rows.value = rows.value.slice().reverse(); },
  ));

  results.push(await measure(
    `append 100 to ${N}`,
    setupList,
    () => { rows.value = [...rows.value, ...buildRows(100)]; },
  ));

  results.push(await measure(
    `clear ${N} rows`,
    setupList,
    () => { rows.value = []; },
  ));

  if (mountedEl) (mountedEl as ChildNode).remove();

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
