import { Component, FlintElement, html, signal, effect } from '@flint/core';
import type { Signal } from '@flint/core';

function debounced<T>(source: Signal<T>, ms: number): Signal<T> {
  const out = signal(source.peek());
  let timer: ReturnType<typeof setTimeout> | undefined;
  effect(() => {
    const v = source.value;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { out.value = v; }, ms);
  });
  return out;
}

@Component({ selector: 'demo-debounced-search', shadow: 'none' })
export class DemoDebouncedSearch extends FlintElement {
  query = signal('');
  debouncedQuery = debounced(this.query, 400);

  render() {
    return html`
      <div class="space-y-3">
        <input
          class="block w-full px-2 py-1 rounded bg-slate-800 text-white border border-slate-700"
          placeholder="Type here…"
          .value=${this.query}
          @input=${(e: Event) => { this.query.value = (e.target as HTMLInputElement).value; }}
        />
        <div class="grid grid-cols-2 gap-2 text-xs font-mono">
          <div class="p-2 rounded bg-slate-900">
            <div class="text-slate-500">live</div>
            <div class="text-orange-300 truncate">"${this.query}"</div>
          </div>
          <div class="p-2 rounded bg-slate-900">
            <div class="text-slate-500">debounced (400ms)</div>
            <div class="text-emerald-300 truncate">"${this.debouncedQuery}"</div>
          </div>
        </div>
        <div class="text-xs text-slate-500">
          The right value lags 400ms behind. Stop typing → it catches up.
        </div>
      </div>
    `;
  }
}
