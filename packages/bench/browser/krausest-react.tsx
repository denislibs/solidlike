/**
 * krausest-style benchmark — React 19 implementation.
 *
 * React doesn't expose per-row fine-grained reactivity primitives — the
 * canonical krausest React entry uses `useState<Row[]>` at the top and
 * relies on key-based reconciliation + `React.memo` per row to skip
 * unchanged rows. This is the idiomatic shape.
 *
 * Same `window.__krausest__` API as the Flint/Solid runners. The driver
 * (`run-krausest.mts`) consumes it verbatim.
 */
/* eslint-disable react-refresh/only-export-components */
import { useState, useCallback, memo, type Dispatch, type SetStateAction } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { buildData, resetIds, type RowData } from './krausest-data.js';

type Row = RowData;

let setRowsRef: Dispatch<SetStateAction<Row[]>>;
let setSelectedIdRef: Dispatch<SetStateAction<number | null>>;
let rowsRef: Row[] = [];
let selectedIdRef: number | null = null;

interface RowViewProps {
  row: Row;
  selected: boolean;
  onSelect: (id: number) => void;
  onRemove: (id: number) => void;
}

const RowView = memo(function RowView(props: RowViewProps) {
  return (
    <tr className={props.selected ? 'danger' : ''}>
      <td className="col-md-1">{props.row.id}</td>
      <td className="col-md-4">
        <a onClick={() => props.onSelect(props.row.id)}>{props.row.label}</a>
      </td>
      <td className="col-md-1">
        <a onClick={() => props.onRemove(props.row.id)}>
          <span className="glyphicon glyphicon-remove" aria-hidden="true"></span>
        </a>
      </td>
      <td className="col-md-6"></td>
    </tr>
  );
});

function App(): JSX.Element {
  const [rows, setRows] = useState<Row[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  setRowsRef = setRows;
  setSelectedIdRef = setSelectedId;
  rowsRef = rows;
  selectedIdRef = selectedId;

  const onSelect = useCallback((id: number) => setSelectedId(id), []);
  const onRemove = useCallback(
    (id: number) => setRows((rs) => rs.filter((r) => r.id !== id)),
    [],
  );

  return (
    <table className="table table-hover table-striped test-data">
      <tbody>
        {rows.map((r) => (
          <RowView
            key={r.id}
            row={r}
            selected={selectedId === r.id}
            onSelect={onSelect}
            onRemove={onRemove}
          />
        ))}
      </tbody>
    </table>
  );
}

const host = document.getElementById('host')!;
createRoot(host).render(<App />);

// ─── Krausest driver API ────────────────────────────────────────────────────

type OpName =
  | 'create1k' | 'create10k' | 'replace1k'
  | 'partialUpdate' | 'selectRow' | 'swapRows' | 'removeRow'
  | 'appendRows' | 'clearRows';

function reset(): void {
  flushSync(() => {
    setRowsRef([]);
    setSelectedIdRef(null);
  });
  resetIds();
}

function appendData(count: number): void {
  setRowsRef((rs) => [...rs, ...buildData(count)]);
}
function replaceData(count: number): void {
  setRowsRef(buildData(count));
}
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
function removeRow(id: number): void {
  setRowsRef((rs) => rs.filter((r) => r.id !== id));
}
function selectRow(id: number): void {
  setSelectedIdRef(id);
}
function clearRows(): void {
  setRowsRef([]);
  setSelectedIdRef(null);
}

async function setup(op: OpName): Promise<void> {
  reset();
  // Setup state matches the Flint/Solid harness, applied via flushSync so the
  // pre-op DOM is fully committed before measurement starts.
  flushSync(() => {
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
  });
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
