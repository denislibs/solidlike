/**
 * krausest-style benchmark — Solid implementation.
 *
 * Mirror of krausest-flint.tsx: per-row signals for label, top-level
 * selectedId signal, same operation set, same measurement protocol.
 */
import { createSignal, For, type Accessor, type Setter } from 'solid-js';
import { render } from 'solid-js/web';
import { buildData, resetIds, type RowData } from './krausest-data.js';

interface Row {
  id: number;
  label: Accessor<string>;
  setLabel: Setter<string>;
}

const [rows, setRows] = createSignal<Row[]>([]);
const [selectedId, setSelectedId] = createSignal<number | null>(null);

function makeRow(d: RowData): Row {
  const [label, setLabel] = createSignal(d.label);
  return { id: d.id, label, setLabel };
}

function appendData(count: number): void {
  setRows([...rows(), ...buildData(count).map(makeRow)]);
}

function replaceData(count: number): void {
  setRows(buildData(count).map(makeRow));
}

function partialUpdate(): void {
  const r = rows();
  for (let i = 0; i < r.length; i += 10) r[i]!.setLabel((s) => s + ' !!!');
}

function swapRows(): void {
  const r = rows();
  if (r.length < 999) return;
  const next = r.slice();
  const a = next[1]!;
  next[1] = next[998]!;
  next[998] = a;
  setRows(next);
}

function removeRow(id: number): void {
  setRows(rows().filter((r) => r.id !== id));
}

function selectRow(id: number): void {
  setSelectedId(id);
}

function clearRows(): void {
  setRows([]);
  setSelectedId(null);
}

const RowView = (props: { row: Row }) => {
  const id = props.row.id;
  return (
    <tr classList={{ danger: selectedId() === id }}>
      <td class="col-md-1">{id}</td>
      <td class="col-md-4">
        <a onClick={() => selectRow(id)}>{props.row.label()}</a>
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

const App = () => (
  <table class="table table-hover table-striped test-data">
    <tbody>
      <For each={rows()}>{(r) => <RowView row={r} />}</For>
    </tbody>
  </table>
);

render(() => <App />, document.getElementById('host')!);

type OpName =
  | 'create1k' | 'create10k' | 'replace1k'
  | 'partialUpdate' | 'selectRow' | 'swapRows' | 'removeRow'
  | 'appendRows' | 'clearRows';

function reset(): void {
  setRows([]);
  setSelectedId(null);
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
      replaceData(1000);
      break;
    case 'appendRows':
      replaceData(10000);
      break;
    case 'clearRows':
      replaceData(1000);
      break;
  }
  await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
}

function trigger(op: OpName): void {
  switch (op) {
    case 'create1k':       replaceData(1000); break;
    case 'create10k':      replaceData(10000); break;
    case 'replace1k':      replaceData(1000); break;
    case 'partialUpdate':  partialUpdate(); break;
    case 'selectRow':      selectRow(rows()[Math.min(5, rows().length - 1)]!.id); break;
    case 'swapRows':       swapRows(); break;
    case 'removeRow':      removeRow(rows()[4]!.id); break;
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
  rowCount: () => rows().length,
};
