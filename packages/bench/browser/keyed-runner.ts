/**
 * Real-browser keyed list benchmark. Runs the same scenarios as keyed.bench.ts
 * but in actual Chrome via performance.now() — to validate whether happy-dom's
 * "~42ms for swap" was an artefact or a real reconciler issue.
 */
import { html, signal } from '@flint/core';
import { mount } from '@flint/template';
import type { TemplateResult } from '@flint/core';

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

function renderRows(rows: Row[]): TemplateResult {
  return html`<ul>${rows.map((r) =>
    html`<li key=${r.id}>${r.label}</li>`,
  )}</ul>`;
}

interface Result { name: string; medianMs: number; minMs: number; maxMs: number; samples: number }

async function measure(name: string, setup: () => void, op: () => void): Promise<Result> {
  // Warm up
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

  // ─── create ──────────────────────────────────────────────────────
  results.push(await measure(
    `create ${N} rows`,
    () => { host.replaceChildren(); },
    () => {
      const items = signal(buildRows(N));
      mount(host, html`${() => renderRows(items.value)}`);
    },
  ));

  // ─── reusable setup for update tests ─────────────────────────────
  let items: ReturnType<typeof signal<Row[]>>;
  const setupList = () => {
    host.replaceChildren();
    items = signal(buildRows(N));
    mount(host, html`${() => renderRows(items.value)}`);
  };

  results.push(await measure(
    `replace ${N} rows (new ids)`,
    setupList,
    () => { items.value = buildRows(N); },
  ));

  results.push(await measure(
    `swap rows 1 ↔ ${N - 2}`,
    setupList,
    () => {
      const copy = items.value.slice();
      const tmp = copy[1]!;
      copy[1] = copy[N - 2]!;
      copy[N - 2] = tmp;
      items.value = copy;
    },
  ));

  results.push(await measure(
    `reverse ${N} rows`,
    setupList,
    () => { items.value = items.value.slice().reverse(); },
  ));

  results.push(await measure(
    `append 100 to ${N}`,
    setupList,
    () => { items.value = [...items.value, ...buildRows(100)]; },
  ));

  results.push(await measure(
    `clear ${N} rows`,
    setupList,
    () => { items.value = []; },
  ));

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

  // Expose results for playwright runner
  (window as any).__results__ = results;
  (window as any).__done__ = true;
}

run();
