import { Component, FlintElement, html, signal } from '@flint/core';
import { persisted } from '@flint/store';

@Component({ selector: 'demo-persisted', shadow: 'none' })
export class DemoPersisted extends FlintElement {
  count = persisted(signal(0), { key: 'flint:docs:demo:count', version: 1 });

  render() {
    return html`
      <div class="space-y-2">
        <div class="flex items-center gap-3">
          <button class="px-3 py-1 rounded bg-slate-700 text-white" @click=${() => this.count.value--}>−</button>
          <span class="text-2xl font-mono tabular-nums" style="min-width:3ch;text-align:center">
            ${this.count}
          </span>
          <button class="px-3 py-1 rounded bg-orange-500 text-white" @click=${() => this.count.value++}>+</button>
        </div>
        <div class="text-xs text-slate-500">
          Reload the page — your count is still there. (key: <code>flint:docs:demo:count</code>)
        </div>
      </div>
    `;
  }
}
