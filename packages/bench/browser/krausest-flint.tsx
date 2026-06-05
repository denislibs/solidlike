/**
 * krausest-style benchmark — Flint implementation (jsx-compiler → dom-runtime).
 *
 * Per-row state lives in per-row signals (`label`, `selected`) so partial
 * updates and selection toggles only touch the affected text/class nodes —
 * no `<For>` re-render. Matches Solid's classic krausest entry shape.
 *
 * Exposes `window.__krausest__ = { setup, op, getRowCount }` for the
 * Playwright driver. Timing is done in-page via double `requestAnimation-
 * Frame` — the second callback fires AFTER the frame paints, so the
 * delta from operation start captures the full script + style + layout +
 * paint cost.
 */
import { signal, For, type Signal } from '@flint/core';
import '@flint/dom-runtime';
import { buildData, resetIds, type RowData } from './krausest-data.js';

interface Row {
  id: number;
  label: Signal<string>;
}

const rows = signal<Row[]>([]);
const selectedId = signal<number | null>(null);

function makeRow(d: RowData): Row {
  return { id: d.id, label: signal(d.label) };
}

function appendData(count: number): void {
  const fresh = buildData(count).map(makeRow);
  rows.value = [...rows.value, ...fresh];
}

function replaceData(count: number): void {
  rows.value = buildData(count).map(makeRow);
}

function partialUpdate(): void {
  const r = rows.value;
  for (let i = 0; i < r.length; i += 10) {
    const row = r[i]!;
    row.label.value = row.label.value + ' !!!';
  }
}

function swapRows(): void {
  const r = rows.value;
  if (r.length < 999) return;
  const a = r[1]!;
  const b = r[998]!;
  const next = r.slice();
  next[1] = b;
  next[998] = a;
  rows.value = next;
}

function removeRow(id: number): void {
  rows.value = rows.value.filter((r) => r.id !== id);
}

function selectRow(id: number): void {
  selectedId.value = id;
}

function clearRows(): void {
  rows.value = [];
  selectedId.value = null;
}

// ─── Row component ──────────────────────────────────────────────────────────
// Click handlers as inline arrows; in the krausest variants this is sometimes
// hoisted, but inline is the natural JSX shape and we want to bench what
// users actually write.

const RowView = (props: { row: Row }) => {
  const id = props.row.id;
  const isSel = () => selectedId.value === id;
  return (
    <tr class={() => (isSel() ? 'danger' : '')}>
      <td class="col-md-1">{id}</td>
      <td class="col-md-4">
        <a onClick={() => selectRow(id)}>{() => props.row.label.value}</a>
      </td>
      <td class="col-md-1">
        <a onClick={() => removeRow(id)}>
          <span class="glyphicon glyphicon-remove" aria-hidden="true"></span>
        </a>
      </td>
      <td class="col-md-6"></td>
    </tr>
  );
};

// ─── App mount ──────────────────────────────────────────────────────────────

const App = () => (
  <table class="table table-hover table-striped test-data">
    <tbody>
      <For each={rows} by={(r: Row) => r.id}>
        {(r: Row) => <RowView row={r} />}
      </For>
    </tbody>
  </table>
);

import { render } from '@flint/core';
const host = document.getElementById('host') as HTMLElement;
render(() => <App />, host);

// ─── Krausest driver API ────────────────────────────────────────────────────

type OpName =
  | 'create1k' | 'create10k' | 'replace1k'
  | 'partialUpdate' | 'selectRow' | 'swapRows' | 'removeRow'
  | 'appendRows' | 'clearRows';

function reset(): void {
  rows.value = [];
  selectedId.value = null;
  resetIds();
}

// `setup` is run BEFORE the timed op; its cost is excluded from the measurement.
// Most ops need a pre-existing list of rows.
async function setup(op: OpName): Promise<void> {
  reset();
  switch (op) {
    case 'create1k':
    case 'create10k':
      // No pre-state needed.
      break;
    case 'replace1k':
    case 'partialUpdate':
    case 'selectRow':
    case 'swapRows':
    case 'removeRow':
      replaceData(1000);
      break;
    case 'appendRows':
      replaceData(10000);
      break;
    case 'clearRows':
      replaceData(1000);
      break;
  }
  // Wait one frame so any setup-induced render settles before measurement.
  await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
}

function trigger(op: OpName): void {
  switch (op) {
    case 'create1k':       replaceData(1000); break;
    case 'create10k':      replaceData(10000); break;
    case 'replace1k':      replaceData(1000); break;
    case 'partialUpdate':  partialUpdate(); break;
    case 'selectRow':      selectRow(rows.value[Math.min(5, rows.value.length - 1)]!.id); break;
    case 'swapRows':       swapRows(); break;
    case 'removeRow':      removeRow(rows.value[4]!.id); break;
    case 'appendRows':     appendData(1000); break;
    case 'clearRows':      clearRows(); break;
  }
}

// Measure end-to-end: from op start to second rAF callback (= after paint).
// Double-rAF is the standard cross-browser trick to land AFTER the commit.
function measureOnce(op: OpName): Promise<number> {
  return new Promise<number>((resolve) => {
    const t0 = performance.now();
    trigger(op);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        resolve(performance.now() - t0);
      });
    });
  });
}

(window as unknown as Record<string, unknown>).__krausest__ = {
  setup,
  measureOnce,
  rowCount: () => rows.value.length,
};
