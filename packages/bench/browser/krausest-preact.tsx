/**
 * krausest-style benchmark — Preact 10 implementation.
 *
 * Same shape as the React runner (top-level state + key-based reconcile +
 * memoised row component), but using Preact's lighter runtime. Useful as a
 * data point between React (full Fiber) and Solid/Flint (fine-grained).
 */
/* @jsxRuntime automatic */
/* @jsxImportSource preact */
import { useState, useCallback, useMemo } from 'preact/hooks';
import { memo } from 'preact/compat';
import { render } from 'preact';
import { buildData, resetIds, type RowData } from './krausest-data.js';

type Row = RowData;

let setRowsRef: (v: Row[] | ((p: Row[]) => Row[])) => void;
let setSelectedIdRef: (v: number | null) => void;
let rowsRef: Row[] = [];

interface RowViewProps {
  row: Row;
  selected: boolean;
  onSelect: (id: number) => void;
  onRemove: (id: number) => void;
}

const RowView = memo(function RowView(props: RowViewProps) {
  return (
    <tr class={props.selected ? 'danger' : ''}>
      <td class="col-md-1">{props.row.id}</td>
      <td class="col-md-4">
        <a onClick={() => props.onSelect(props.row.id)}>{props.row.label}</a>
      </td>
      <td class="col-md-1">
        <a onClick={() => props.onRemove(props.row.id)}>
          <span class="glyphicon glyphicon-remove" aria-hidden="true"></span>
        </a>
      </td>
      <td class="col-md-6"></td>
    </tr>
  );
});

function App() {
  const [rows, setRows] = useState<Row[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  setRowsRef = setRows;
  setSelectedIdRef = setSelectedId;
  rowsRef = rows;

  const onSelect = useCallback((id: number) => setSelectedId(id), []);
  const onRemove = useCallback(
    (id: number) => setRows((rs) => rs.filter((r) => r.id !== id)),
    [],
  );

  // Preact's memo compares with shallow defaults — provide a stable
  // reference for selected predicate by reading at render time.
  const sel = selectedId;
  const items = useMemo(
    () => rows.map((r) => (
      <RowView
        key={r.id}
        row={r}
        selected={sel === r.id}
        onSelect={onSelect}
        onRemove={onRemove}
      />
    )),
    [rows, sel, onSelect, onRemove],
  );

  return (
    <table class="table table-hover table-striped test-data">
      <tbody>{items}</tbody>
    </table>
  );
}

render(<App />, document.getElementById('host')!);

type OpName =
  | 'create1k' | 'create10k' | 'replace1k'
  | 'partialUpdate' | 'selectRow' | 'swapRows' | 'removeRow'
  | 'appendRows' | 'clearRows';

function reset(): void {
  setRowsRef([]);
  setSelectedIdRef(null);
  resetIds();
}
function appendData(count: number): void { setRowsRef((rs) => [...rs, ...buildData(count)]); }
function replaceData(count: number): void { setRowsRef(buildData(count)); }
function partialUpdate(): void {
  setRowsRef((rs) =>
    rs.map((r, i) => (i % 10 === 0 ? { ...r, label: r.label + ' !!!' } : r)),
  );
}
function swapRows(): void {
  setRowsRef((rs) => {
    if (rs.length < 999) return rs;
    const next = rs.slice();
    const a = next[1]!;
    next[1] = next[998]!;
    next[998] = a;
    return next;
  });
}
function removeRow(id: number): void { setRowsRef((rs) => rs.filter((r) => r.id !== id)); }
function selectRow(id: number): void { setSelectedIdRef(id); }
function clearRows(): void { setRowsRef([]); setSelectedIdRef(null); }

async function setup(op: OpName): Promise<void> {
  reset();
  // Preact batches synchronously by default — no flushSync needed.
  switch (op) {
    case 'create1k':
    case 'create10k':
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
    case 'selectRow':      selectRow(rowsRef[Math.min(5, rowsRef.length - 1)]!.id); break;
    case 'swapRows':       swapRows(); break;
    case 'removeRow':      removeRow(rowsRef[4]!.id); break;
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
  rowCount: () => rowsRef.length,
};
