import { Component, FlintElement, html, signal } from '@flint/core';

@Component({ selector: 'demo-counter', shadow: 'none' })
export class DemoCounter extends FlintElement {
  count = signal(0);

  render() {
    return html`
      <div class="flex items-center gap-3">
        <button
          @click=${() => this.count.value--}
          class="px-3 py-1 rounded bg-slate-700 text-white hover:bg-slate-600"
        >−</button>
        <span class="text-2xl font-mono tabular-nums" style="min-width:3ch;text-align:center">
          ${this.count}
        </span>
        <button
          @click=${() => this.count.value++}
          class="px-3 py-1 rounded bg-orange-500 text-white hover:bg-orange-400"
        >+</button>
        <button
          @click=${() => { this.count.value = 0; }}
          class="ml-2 text-sm text-slate-400 hover:text-slate-200"
        >reset</button>
      </div>
    `;
  }
}
