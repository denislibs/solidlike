<script setup lang="ts">
/**
 * krausest-style benchmark — Vue 3 SFC.
 *
 * `shallowRef<Row[]>` for the array (we replace it, never mutate in place);
 * per-row `label` is a plain string field. Partial-update creates a fresh
 * array — Vue's keyed v-for skips unchanged rows by `:key`.
 */
import { shallowRef, ref } from 'vue';
import { buildData, resetIds, type RowData } from './krausest-data.ts';

type Row = RowData;

const rows = shallowRef<Row[]>([]);
const selectedId = ref<number | null>(null);

function appendData(count: number): void {
  rows.value = [...rows.value, ...buildData(count)];
}
function replaceData(count: number): void {
  rows.value = buildData(count);
}
function partialUpdate(): void {
  const r = rows.value;
  const next = new Array<Row>(r.length);
  for (let i = 0; i < r.length; i++) {
    next[i] = i % 10 === 0 ? { ...r[i]!, label: r[i]!.label + ' !!!' } : r[i]!;
  }
  rows.value = next;
}
function swapRows(): void {
  const r = rows.value;
  if (r.length < 999) return;
  const next = r.slice();
  const a = next[1]!;
  next[1] = next[998]!;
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

type OpName =
  | 'create1k' | 'create10k' | 'replace1k'
  | 'partialUpdate' | 'selectRow' | 'swapRows' | 'removeRow'
  | 'appendRows' | 'clearRows';

function reset(): void {
  rows.value = [];
  selectedId.value = null;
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
    case 'selectRow':      selectRow(rows.value[Math.min(5, rows.value.length - 1)]!.id); break;
    case 'swapRows':       swapRows(); break;
    case 'removeRow':      removeRow(rows.value[4]!.id); break;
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

;(window as unknown as Record<string, unknown>).__krausest__ = {
  setup,
  measureOnce,
  rowCount: () => rows.value.length,
};
</script>

<template>
  <table class="table table-hover table-striped test-data">
    <tbody>
      <tr
        v-for="r in rows"
        :key="r.id"
        :class="{ danger: selectedId === r.id }"
      >
        <td class="col-md-1">{{ r.id }}</td>
        <td class="col-md-4">
          <a @click="selectRow(r.id)">{{ r.label }}</a>
        </td>
        <td class="col-md-1">
          <a @click="removeRow(r.id)">
            <span class="glyphicon glyphicon-remove" aria-hidden="true"></span>
          </a>
        </td>
        <td class="col-md-6"></td>
      </tr>
    </tbody>
  </table>
</template>
