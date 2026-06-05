<script lang="ts">
  /**
   * krausest-style benchmark — Svelte 5 (runes mode).
   *
   * `$state` for the row array and selectedId. Svelte 5's compiler emits
   * fine-grained updates: changing `rows[i].label` mutates only the bound
   * text node — no array walk.
   */
  import { buildData, resetIds, type RowData } from './krausest-data.ts';

  type Row = RowData;

  let rows = $state<Row[]>([]);
  let selectedId = $state<number | null>(null);

  function appendData(count: number) { rows = [...rows, ...buildData(count)]; }
  function replaceData(count: number) { rows = buildData(count); }
  function partialUpdate() {
    for (let i = 0; i < rows.length; i += 10) {
      rows[i].label = rows[i].label + ' !!!';
    }
  }
  function swapRows() {
    if (rows.length < 999) return;
    const next = rows.slice();
    const a = next[1];
    next[1] = next[998];
    next[998] = a;
    rows = next;
  }
  function removeRow(id: number) { rows = rows.filter(r => r.id !== id); }
  function selectRow(id: number) { selectedId = id; }
  function clearRows() { rows = []; selectedId = null; }

  type OpName =
    | 'create1k' | 'create10k' | 'replace1k'
    | 'partialUpdate' | 'selectRow' | 'swapRows' | 'removeRow'
    | 'appendRows' | 'clearRows';

  function reset() {
    rows = [];
    selectedId = null;
    resetIds();
  }

  async function setup(op: OpName) {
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
    await new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r())));
  }

  function trigger(op: OpName) {
    switch (op) {
      case 'create1k':       replaceData(1000); break;
      case 'create10k':      replaceData(10000); break;
      case 'replace1k':      replaceData(1000); break;
      case 'partialUpdate':  partialUpdate(); break;
      case 'selectRow':      selectRow(rows[Math.min(5, rows.length - 1)].id); break;
      case 'swapRows':       swapRows(); break;
      case 'removeRow':      removeRow(rows[4].id); break;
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
  };
</script>

<table class="table table-hover table-striped test-data">
  <tbody>
    {#each rows as r (r.id)}
      <tr class:danger={selectedId === r.id}>
        <td class="col-md-1">{r.id}</td>
        <td class="col-md-4">
          <a onclick={() => selectRow(r.id)}>{r.label}</a>
        </td>
        <td class="col-md-1">
          <a onclick={() => removeRow(r.id)}>
            <span class="glyphicon glyphicon-remove" aria-hidden="true"></span>
          </a>
        </td>
        <td class="col-md-6"></td>
      </tr>
    {/each}
  </tbody>
</table>
