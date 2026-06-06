/**
 * krausest-style benchmark — vanilla JS baseline.
 *
 * Hand-rolled imperative DOM updates. No reactivity, no diff — every op
 * manipulates the DOM directly with the minimum work it requires. Used
 * as the "speed of light" for the table — frameworks above this number
 * are paying for ergonomics.
 */
import { buildData, resetIds, type RowData } from './krausest-data.js';

type Row = RowData;

const tbody = document.createElement('tbody');
const table = document.createElement('table');
table.className = 'table table-hover table-striped test-data';
table.appendChild(tbody);
const host = document.getElementById('host')!;
host.appendChild(table);

const rowById = new Map<number, HTMLTableRowElement>();
let rows: Row[] = [];
let selectedId: number | null = null;
let selectedTr: HTMLTableRowElement | null = null;

function buildRowTr(r: Row): HTMLTableRowElement {
  const tr = document.createElement('tr');
  const td1 = document.createElement('td');
  td1.className = 'col-md-1';
  td1.textContent = String(r.id);
  const td2 = document.createElement('td');
  td2.className = 'col-md-4';
  const a1 = document.createElement('a');
  a1.textContent = r.label;
  a1.addEventListener('click', () => selectRow(r.id));
  td2.appendChild(a1);
  const td3 = document.createElement('td');
  td3.className = 'col-md-1';
  const a2 = document.createElement('a');
  const span = document.createElement('span');
  span.className = 'glyphicon glyphicon-remove';
  span.setAttribute('aria-hidden', 'true');
  a2.appendChild(span);
  a2.addEventListener('click', () => removeRow(r.id));
  td3.appendChild(a2);
  const td4 = document.createElement('td');
  td4.className = 'col-md-6';
  tr.append(td1, td2, td3, td4);
  rowById.set(r.id, tr);
  return tr;
}

function replaceData(count: number): void {
  rowById.clear();
  tbody.textContent = '';
  rows = buildData(count);
  for (const r of rows) tbody.appendChild(buildRowTr(r));
  selectedTr = null;
}

function appendData(count: number): void {
  const fresh = buildData(count);
  for (const r of fresh) {
    rows.push(r);
    tbody.appendChild(buildRowTr(r));
  }
}

function partialUpdate(): void {
  for (let i = 0; i < rows.length; i += 10) {
    const r = rows[i]!;
    r.label = r.label + ' !!!';
    // Row's label is in the first <a> of the second <td>.
    const tr = rowById.get(r.id)!;
    const a = tr.children[1]!.firstChild as HTMLAnchorElement;
    a.firstChild!.nodeValue = r.label;
  }
}

function swapRows(): void {
  if (rows.length < 999) return;
  const a = rows[1]!;
  const b = rows[998]!;
  rows[1] = b;
  rows[998] = a;
  const trA = rowById.get(a.id)!;
  const trB = rowById.get(b.id)!;
  // Swap two existing rows by relocating with moveBefore (or insertBefore).
  const afterA = trA.nextSibling;
  const afterB = trB.nextSibling;
  tbody.insertBefore(trA, afterB);
  tbody.insertBefore(trB, afterA);
}

function removeRow(id: number): void {
  const idx = rows.findIndex((r) => r.id === id);
  if (idx < 0) return;
  rows.splice(idx, 1);
  const tr = rowById.get(id);
  if (tr) {
    tr.remove();
    rowById.delete(id);
  }
}

function selectRow(id: number): void {
  if (selectedTr) selectedTr.classList.remove('danger');
  selectedId = id;
  const tr = rowById.get(id);
  if (tr) {
    tr.classList.add('danger');
    selectedTr = tr;
  } else {
    selectedTr = null;
  }
}

function clearRows(): void {
  rows = [];
  rowById.clear();
  tbody.textContent = '';
  selectedTr = null;
  selectedId = null;
}

type OpName =
  | 'create1k' | 'create10k' | 'replace1k'
  | 'partialUpdate' | 'selectRow' | 'swapRows' | 'removeRow'
  | 'appendRows' | 'clearRows';

function reset(): void {
  rows = [];
  rowById.clear();
  tbody.textContent = '';
  selectedTr = null;
  selectedId = null;
  resetIds();
}

async function setup(op: OpName): Promise<void> {
  reset();
  switch (op) {
    case 'create1k':
    case 'create10k':
      break;
    case 'replace1k':
    case 'partialUpdate':
    case 'selectRow':
    case 'swapRows':
    case 'removeRow':
      replaceData(1000); break;
    case 'appendRows':
      replaceData(10000); break;
    case 'clearRows':
      replaceData(1000); break;
  }
  await new Promise<void>((r) =>
    requestAnimationFrame(() => requestAnimationFrame(() => r())),
  );
}

function trigger(op: OpName): void {
  switch (op) {
    case 'create1k':       replaceData(1000); break;
    case 'create10k':      replaceData(10000); break;
    case 'replace1k':      replaceData(1000); break;
    case 'partialUpdate':  partialUpdate(); break;
    case 'selectRow':      selectRow(rows[Math.min(5, rows.length - 1)]!.id); break;
    case 'swapRows':       swapRows(); break;
    case 'removeRow':      removeRow(rows[4]!.id); break;
    case 'appendRows':     appendData(1000); break;
    case 'clearRows':      clearRows(); break;
  }
}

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
  rowCount: () => rows.length,
  // Silence unused-var lint when selectedId isn't read externally.
  _peek: () => selectedId,
};
