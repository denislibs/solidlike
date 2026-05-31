/**
 * Keyed list benchmarks — the main consumer of the reconciler. These are
 * the operations that js-framework-benchmark cares most about:
 *
 *   - create:   render an empty list with N items
 *   - replace:  swap all N items for new ones
 *   - swap:     swap items at index 1 and N-2
 *   - reverse:  reverse the whole list
 *   - append:   add 100 to the end
 *   - clear:    empty the list
 */
import '../src/dom-setup.js';
import { freshHost, cleanup } from '../src/dom-setup.js';
import { Bench } from 'tinybench';
import { html, mount, signal } from '@flint/core';
import { printResults } from '../src/format.js';

const N = 1000;

interface Row { id: number; label: string }

let nextId = 1;
function buildRows(count: number): Row[] {
  const out: Row[] = [];
  for (let i = 0; i < count; i++) {
    out.push({ id: nextId++, label: `row-${nextId}` });
  }
  return out;
}

function renderRows(rows: Row[]) {
  return html`<ul>${rows.map((r) =>
    html`<li key=${r.id}>${r.label}</li>`,
  )}</ul>`;
}

async function run() {
  const b = new Bench({ time: 500, iterations: 20 });

  // ─── create ──────────────────────────────────────────────────────
  b.add(`create ${N} keyed rows`, () => {
    const host = freshHost();
    const items = signal(buildRows(N));
    mount(host, html`${() => renderRows(items.value)}`);
    cleanup();
  });

  // ─── replace ─────────────────────────────────────────────────────
  // Pre-built host + initial items kept between iterations.
  let replaceHost: HTMLElement;
  let replaceItems = signal<Row[]>([]);
  function resetReplace() {
    cleanup();
    replaceHost = freshHost();
    replaceItems = signal(buildRows(N));
    mount(replaceHost, html`${() => renderRows(replaceItems.value)}`);
  }
  b.add(`replace ${N} rows (new ids)`, async () => {
    replaceItems.value = buildRows(N);
    await Promise.resolve();
    await Promise.resolve();
  }, { beforeEach: () => { resetReplace(); } });

  // ─── swap rows 1 and N-2 ─────────────────────────────────────────
  let swapItems = signal<Row[]>([]);
  function resetSwap() {
    cleanup();
    const host = freshHost();
    swapItems = signal(buildRows(N));
    mount(host, html`${() => renderRows(swapItems.value)}`);
  }
  b.add(`swap rows 1 ↔ ${N - 2}`, async () => {
    const copy = swapItems.value.slice();
    const a = copy[1]!, c = copy[N - 2]!;
    copy[1] = c;
    copy[N - 2] = a;
    swapItems.value = copy;
    await Promise.resolve();
    await Promise.resolve();
  }, { beforeEach: () => { resetSwap(); } });

  // ─── reverse ─────────────────────────────────────────────────────
  let revItems = signal<Row[]>([]);
  function resetRev() {
    cleanup();
    const host = freshHost();
    revItems = signal(buildRows(N));
    mount(host, html`${() => renderRows(revItems.value)}`);
  }
  b.add(`reverse ${N} rows`, async () => {
    revItems.value = revItems.value.slice().reverse();
    await Promise.resolve();
    await Promise.resolve();
  }, { beforeEach: () => { resetRev(); } });

  // ─── append 100 ──────────────────────────────────────────────────
  let appItems = signal<Row[]>([]);
  function resetApp() {
    cleanup();
    const host = freshHost();
    appItems = signal(buildRows(N));
    mount(host, html`${() => renderRows(appItems.value)}`);
  }
  b.add(`append 100 rows to ${N}`, async () => {
    appItems.value = [...appItems.value, ...buildRows(100)];
    await Promise.resolve();
    await Promise.resolve();
  }, { beforeEach: () => { resetApp(); } });

  // ─── clear ───────────────────────────────────────────────────────
  let clrItems = signal<Row[]>([]);
  function resetClr() {
    cleanup();
    const host = freshHost();
    clrItems = signal(buildRows(N));
    mount(host, html`${() => renderRows(clrItems.value)}`);
  }
  b.add(`clear ${N} rows`, async () => {
    clrItems.value = [];
    await Promise.resolve();
    await Promise.resolve();
  }, { beforeEach: () => { resetClr(); } });

  await b.run();
  printResults(b, `Keyed list benchmarks (N=${N})`);
}

run().catch((e) => { console.error(e); process.exit(1); });
